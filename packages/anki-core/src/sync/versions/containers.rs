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

use super::header::{self, SEED};
use crate::sync::rows::Change;
use ring::{digest, hmac};
use rusqlite::{params, Connection, Error::InvalidQuery, OptionalExtension, Result};
use std::collections::BTreeMap;

pub(super) const ENTER: &str = "00";
pub(super) const CREATE: &str = "01";
pub(super) const REMOVE: &str = "02";
pub(in crate::sync) const REPLACE: &str = "03";
// A member row must always have a visible parent, including while
// its own proposal is pending. Field layouts instead hold a group
// of rows at one generation, so they have no single parent here.
#[derive(Clone, Copy)]
pub(in crate::sync) enum Parent {
    Deck(i64),
    Preset(i64),
}

impl Parent {
    pub(in crate::sync) fn resource(self, secret: &[u8]) -> String {
        match self {
            Self::Deck(id) => resource(secret, id),
            Self::Preset(id) => super::presets::resource(secret, "preset-life", id),
        }
    }
}

pub(super) type Guards = BTreeMap<String, (&'static str, Option<Parent>)>;

pub(in crate::sync) fn resource(secret: &[u8], id: i64) -> String {
    let key = hmac::Key::new(hmac::HMAC_SHA256, secret);
    let digest = hmac::sign(&key, format!("Orbit/deck-generation/v1/{id}").as_bytes());
    hex::encode(&digest.as_ref()[..16])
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
        .map(|(id, kind)| (resource(secret, id), (kind, Some(Parent::Deck(id)))))
        .collect())
}

pub(in crate::sync) fn version(db: &Connection, key: &str) -> Result<String> {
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
    if !header::guarded(header) {
        return Ok(());
    }
    header.push_str(&format!("{:08x}", guards.len()));
    let mut enqueue =
        db.prepare_cached("INSERT INTO orbit_proposals(resource,op) VALUES(?1,?2)")?;
    for (key, (kind, target)) in guards {
        let life = format!("g:{key}");
        let members = format!("m:{key}");
        let expected = if kind == ENTER {
            let pending = db
                .prepare_cached(
                    "SELECT op FROM orbit_proposals WHERE resource=?1 ORDER BY seq DESC LIMIT 1",
                )?
                .query_row([&life], |r| r.get::<_, String>(0))
                .optional()?;
            match pending {
                Some(op) => op,
                // A peer's reorder can arrive before the rejection of
                // our last edit. A new edit still uses visible labels.
                None if target.is_none() => match super::layouts::visible(db, &key)? {
                    Some(generation) => generation,
                    None => version(db, &life)?,
                },
                // A local write against a confirmed tombstone can only
                // be retained as a conflict, never resurrect that deck.
                None => version(db, &life)?.trim_start_matches('-').to_owned(),
            }
        } else {
            let mut contents = version(db, &members)?;
            let mut stmt =
                db.prepare_cached("SELECT op FROM orbit_proposals WHERE resource=?1 ORDER BY seq")?;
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
pub(super) fn verify(guards: Guards, header: &str) -> Result<Vec<Parent>> {
    let advertised = header::guards(header)?;
    if advertised.len() != guards.len() {
        return Err(InvalidQuery);
    }
    let mut parents = Vec::with_capacity(guards.len());
    for ((key, (kind, target)), guard) in guards.into_iter().zip(advertised) {
        parents.extend(target);
        if guard.kind != kind || guard.key != key {
            return Err(InvalidQuery);
        }
    }
    Ok(parents)
}

// Call on the writer even if the import was staged on a worker. A
// concurrent local edit cannot change the confirmed generation.
pub(in crate::sync) fn confirm(db: &Connection, id: &str, body: &str) -> Result<()> {
    let mut put = db.prepare_cached("INSERT OR REPLACE INTO orbit_versions VALUES(?1,?2)")?;
    for header::Guard {
        kind,
        key,
        expected,
    } in header::guards(body)?
    {
        let life = format!("g:{key}");
        let members = format!("m:{key}");
        let current = version(db, &life)?;
        let contents = version(db, &members)?;
        let removed = current.starts_with('-');
        match kind {
            ENTER if !removed && current == expected => (),
            REPLACE if !removed && contents == expected => {
                put.execute(params![life, id])?;
            }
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
