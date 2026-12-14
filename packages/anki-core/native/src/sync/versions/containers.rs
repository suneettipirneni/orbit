//! Version 3 prepends deck guards to the conditional write set. An
//! admission needs the current deck generation. Closing a generation
//! also requires observing all admissions, including offline ones.
//!
//! A generation identifies an incarnation of a deck. A separate digest
//! records admissions within it. Independent admissions can cite the same
//! generation, while deletion must also account for every accepted child.
//!
//! ```text
//! create -> admit A -> admit B -> delete -> recreate
//! life L ----------------------- closed --> life M
//! ```
//!
//! A delayed addition citing L cannot attach to M even when the local deck
//! ID was reused. Match the byte order and digest truncation in the relay's
//! authority/containers.rs or replicas will disagree after the first edit.

use super::{Change, SEED, START};
use ring::{digest, hmac};
use rusqlite::{params, Connection, Error::InvalidQuery, OptionalExtension, Result};
use std::collections::BTreeMap;

pub(super) const MARKER: &str = "4f726269742f7772697465732f763300";
const WIDTH: usize = 2 + 32 + 24;
const ENTER: &str = "00";
const CREATE: &str = "01";
const REMOVE: &str = "02";
type Guards = BTreeMap<String, (&'static str, i64)>;

pub(in crate::sync) fn resource(secret: &[u8], id: i64) -> String {
    let key = hmac::Key::new(hmac::HMAC_SHA256, secret);
    let digest = hmac::sign(&key, format!("Orbit/deck-generation/v1/{id}").as_bytes());
    hex::encode(&digest.as_ref()[..16])
}

pub(super) fn end(body: &str) -> Result<usize> {
    if !body.starts_with(MARKER) {
        return Ok(START);
    }
    let count = body
        .get(START..START + 8)
        .and_then(|s| usize::from_str_radix(s, 16).ok())
        .filter(|n| *n > 0)
        .ok_or(InvalidQuery)?;
    let end = START + 8 + count * WIDTH;
    if end > body.len() {
        return Err(InvalidQuery);
    }
    Ok(end)
}

// One guard per destination, even for a large import. Filtered cards
// depend on both the temporary and the original deck. Moving back to
// the original deck does not introduce a new dependency.
pub(super) fn collect(secret: &[u8], changes: &[Change]) -> Result<Guards> {
    let mut decks = BTreeMap::new();
    for change in changes {
        let (old, new) = (&change.before, &change.after);
        match change.table.as_str() {
            "decks" if old.is_null() != new.is_null() => {
                decks.insert(
                    change.key[0].as_i64().ok_or(InvalidQuery)?,
                    if old.is_null() { CREATE } else { REMOVE },
                );
            }
            "cards" if new.is_array() => {
                for i in [2, 15] {
                    if new[i] == old[2] || new[i] == old[15] {
                        continue;
                    }
                    let id = new[i].as_i64().ok_or(InvalidQuery)?;
                    if id != 0 {
                        decks.entry(id).or_insert(ENTER);
                    }
                }
            }
            _ => {}
        }
    }
    if decks.is_empty() {
        return Ok(Guards::new());
    }
    Ok(decks
        .into_iter()
        .map(|(id, kind)| (resource(secret, id), (kind, id)))
        .collect())
}

fn version(db: &Connection, key: &str) -> Result<String> {
    Ok(db
        .prepare_cached("SELECT op FROM orbit_versions WHERE resource=?1")?
        .query_row([key], |r| r.get(0))
        .optional()?
        .unwrap_or_else(|| SEED.to_owned()))
}

fn advance(prior: &str, op: &str) -> String {
    let bytes = [prior.as_bytes(), op.as_bytes()].concat();
    hex::encode(&digest::digest(&digest::SHA256, &bytes).as_ref()[..12])
}

pub(super) fn propose(
    db: &Connection,
    id: &str,
    guards: Guards,
    header: &mut String,
) -> Result<()> {
    if guards.is_empty() {
        return Ok(());
    }
    header.push_str(&format!("{:08x}", guards.len()));
    let mut enqueue =
        db.prepare_cached("INSERT INTO orbit_proposals(resource,op) VALUES(?1,?2)")?;
    for (key, (kind, _)) in guards {
        let life = format!("g:{key}");
        let members = format!("m:{key}");
        let expected =
            if kind == ENTER {
                let pending = db.prepare_cached(
                "SELECT op FROM orbit_proposals WHERE resource=?1 ORDER BY seq DESC LIMIT 1"
            )?.query_row([&life], |r| r.get::<_,String>(0)).optional()?;
                match pending {
                    Some(op) => op,
                    // A local write against a confirmed tombstone can only
                    // be retained as a conflict, never resurrect that deck.
                    None => version(db, &life)?.trim_start_matches('-').to_owned(),
                }
            } else {
                let mut contents = version(db, &members)?;
                let mut stmt = db.prepare_cached(
                    "SELECT op FROM orbit_proposals WHERE resource=?1 ORDER BY seq",
                )?;
                let mut rows = stmt.query([&members])?;
                while let Some(row) = rows.next()? {
                    contents = advance(&contents, &row.get::<_, String>(0)?);
                }
                enqueue.execute(params![life, id])?;
                contents
            };
        enqueue.execute(params![members, id])?;
        header.push_str(kind);
        header.push_str(&key);
        header.push_str(&expected);
    }
    Ok(())
}

// Validate the complete encrypted operation against the clear routing
// data before any write. The authentication tag covers this prefix too.
pub(super) fn verify(secret: &[u8], changes: &[Change], header: &str) -> Result<Vec<i64>> {
    let guards = collect(secret, changes)?;
    if end(header)? != START + 8 + guards.len() * WIDTH {
        return Err(InvalidQuery);
    }
    let mut decks = Vec::with_capacity(guards.len());
    for ((key, (kind, id)), start) in guards.into_iter().zip((START + 8..).step_by(WIDTH)) {
        decks.push(id);
        if &header[start..start + 2] != kind || header[start + 2..start + 34] != key {
            return Err(InvalidQuery);
        }
    }
    Ok(decks)
}

// Call on the writer even if the import was staged on a worker. A
// concurrent local edit cannot change the confirmed generation.
pub(in crate::sync) fn confirm(db: &Connection, id: &str, body: &str) -> Result<()> {
    let mut put = db.prepare_cached("INSERT OR REPLACE INTO orbit_versions VALUES(?1,?2)")?;
    for start in (START + 8..end(body)?).step_by(WIDTH) {
        let kind = &body[start..start + 2];
        let key = &body[start + 2..start + 34];
        let expected = &body[start + 34..start + WIDTH];
        let life = format!("g:{key}");
        let members = format!("m:{key}");
        let current = version(db, &life)?;
        let contents = version(db, &members)?;
        let removed = current.starts_with('-');
        match kind {
            ENTER if !removed && current == expected => (),
            CREATE if (removed || current == SEED) && contents == expected => {
                put.execute(params![life, id])?;
            }
            REMOVE if !removed && contents == expected => {
                put.execute(params![life, format!("-{id}")])?;
            }
            _ => return Err(InvalidQuery),
        }
        put.execute(params![members, advance(&contents, id)])?;
    }
    Ok(())
}
