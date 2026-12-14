//! Clients describe *which* values they changed and which operation they
//! observed. Only the server advances the accepted version of each resource.
pub(super) mod containers;

use super::{review, rows::Change, tags};
use ring::hmac;
use rusqlite::{params, Connection, Error::InvalidQuery, OptionalExtension, Result};
use serde::Deserialize;
use std::collections::BTreeSet;

// Hex header: marker, u32 count, then (128-bit opaque resource, 96-bit
// predecessor operation) pairs in lexical order. Zero denotes the seed.
const MAGIC: &str = "4f726269742f7772697465732f763100";
const ASSIGN: &str = "4f726269742f7772697465732f763101";
// Version two addresses individual note memberships. Only additive
// transactions can advance multiple stale heads together.
const DELTA: &str = "4f726269742f7772697465732f763200";
const ADD: &str = "4f726269742f7772697465732f763201";
const START: usize = MAGIC.len() + 8;
const WIDTH: usize = 32 + 24;
const SEED: &str = "000000000000000000000000";

#[derive(Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Verdict {
    Accepted,
    Rebased,
    Conflict,
    Staged,
    Legacy,
}

pub(super) fn tag_delta(body: &str) -> bool {
    body.starts_with(ADD) || body.starts_with(DELTA) || body.starts_with(containers::MARKER)
}

fn marker(changes: &[Change], allow_delta: bool) -> &'static str {
    if allow_delta && changes.iter().any(tags::edited) {
        if tags::additions_only(changes) {
            ADD
        } else {
            DELTA
        }
    } else if scalar(changes) {
        ASSIGN
    } else {
        MAGIC
    }
}

pub(super) fn split(body: &str) -> Result<(&str, &str)> {
    if !body.starts_with(MAGIC) && !body.starts_with(ASSIGN) && !tag_delta(body) {
        return Ok(("", body));
    }
    let count = usize::from_str_radix(body.get(MAGIC.len()..START).ok_or(InvalidQuery)?, 16)
        .map_err(|_| InvalidQuery)?;
    let end = containers::end(body)? + count * WIDTH;
    if end + 32 > body.len() || !body.is_ascii() {
        return Err(InvalidQuery);
    }
    Ok(body.split_at(end))
}

// A simple grade has just one authenticated claim, its schedule.
// A transaction with additional claims cannot be linked by guessing
// which predecessor in the sorted header belongs to this card.
pub(super) fn single_claim(body: &str) -> Result<Option<(&str, &str)>> {
    let (header, _) = split(body)?;
    Ok((header.starts_with(MAGIC) && header.len() == START + WIDTH)
        .then(|| header[START..].split_at(32)))
}

// A plain property assignment can be replayed on a newer revision.
// Never give an entire grade, tree move or rich-text edit that privilege.
fn scalar(changes: &[Change]) -> bool {
    // A membership operation targets one set and only its explicit card
    // references. A late delta can replay without resetting other members.
    if let Some(first) = changes.first() {
        if changes
            .iter()
            .all(|c| c.table == "orbit_set_cards" && c.key[0] == first.key[0])
        {
            return true;
        }
    }
    let [change] = changes else { return false };
    let (old, new) = (&change.before, &change.after);
    // A saved search is identified by its editable name. Check its
    // predecessor on every edit to prevent resurrecting a renamed search.
    if change.table == "library" {
        return change.key[0] != "savedFilters";
    }
    // Writing a default can delete the row. It is still an assignment.
    if change.table == "config" {
        return true;
    }
    if !old.is_array() || !new.is_array() {
        return false;
    }
    match change.table.as_str() {
        "orbit_sets" => true,
        "decks" => {
            let parent = |name: &serde_json::Value| {
                name.as_str()
                    .and_then(|s| s.rsplit_once('\u{1f}'))
                    .map(|(path, _)| path.to_owned())
            };
            old[1] != new[1]
                && parent(&old[1]) == parent(&new[1])
                && old[4] == new[4]
                && old[5] == new[5]
        }
        "cards" => {
            old[16] != new[16]
                && (0..18)
                    .filter(|i| !matches!(i, 4 | 5 | 16))
                    .all(|i| old[i] == new[i])
        }
        _ => false,
    }
}

// A change to deck statistics must never reserve the deck name or a
// different card's schedule. Use one resource per editable note field.
fn resources(secret: &[u8], changes: &[Change], delta: bool) -> Result<BTreeSet<String>> {
    let derived = hmac::sign(
        &hmac::Key::new(hmac::HMAC_SHA256, secret),
        b"Orbit/versions/v1",
    );
    let key = hmac::Key::new(hmac::HMAC_SHA256, derived.as_ref());
    let mut result = BTreeSet::new();
    let mut sets = BTreeSet::new();
    for change in changes {
        change.spec()?;
        if change.table == "orbit_set_cards" {
            if sets.insert(change.key[0].as_str().ok_or(InvalidQuery)?) {
                let data = format!("set-members/0/{}", change.key[0]);
                let token = hmac::sign(&key, data.as_bytes());
                result.insert(hex::encode(&token.as_ref()[..16]));
            }
            continue;
        }
        let mut reserve = |domain: &str, ordinal: usize| {
            let data = format!("{domain}/{ordinal}/{}", change.key);
            let token = hmac::sign(&key, data.as_bytes());
            result.insert(hex::encode(&token.as_ref()[..16]));
        };
        let (old, new) = (&change.before, &change.after);
        match change.table.as_str() {
            "cards" => {
                if review::changed_schedule(old, new) {
                    reserve("schedule", 0);
                }
                if old[2] != new[2] {
                    reserve("membership", 0);
                }
                if old[16] != new[16] {
                    reserve("flag", 0);
                }
            }
            "notes" => {
                let before = old[6]
                    .as_str()
                    .unwrap_or("")
                    .split('\u{1f}')
                    .collect::<Vec<_>>();
                let after = new[6]
                    .as_str()
                    .unwrap_or("")
                    .split('\u{1f}')
                    .collect::<Vec<_>>();
                for i in 0..before.len().max(after.len()) {
                    if before.get(i) != after.get(i) {
                        reserve("field", i);
                    }
                }
                if delta && tags::edited(change) {
                    let edits = tags::changes(
                        old[5].as_str().ok_or(InvalidQuery)?,
                        new[5].as_str().ok_or(InvalidQuery)?,
                    );
                    if edits.is_empty() {
                        // A formatting-only rewrite still needs a predecessor.
                        reserve("tags", 0);
                    }
                    for name in edits.into_keys() {
                        reserve(&format!("note-tag/{}", hex::encode(name)), 0);
                    }
                } else if old[5] != new[5] {
                    reserve("tags", 0);
                }
            }
            "decks" if old[1] != new[1] => reserve("deck-name", 0),
            "orbit_sets" => {
                if old[1] != new[1] {
                    reserve("set-title", 0);
                }
                if old[2] != new[2] {
                    reserve("set-visibility", 0);
                }
            }
            "library" => reserve("library", 0),
            "config" => reserve("scheduling", 0),
            "orbit_resolutions" => reserve("resolution", 0),
            _ => {}
        }
    }
    Ok(result)
}

pub(super) fn propose(db: &Connection, id: &str, changes: &[Change]) -> Result<String> {
    let secret = super::packet::secret(db)?;
    let guards = containers::collect(&secret, changes)?;
    let marker = if guards.is_empty() {
        marker(changes, true)
    } else {
        containers::MARKER
    };
    let keys = resources(&secret, changes, tag_delta(marker))?;
    let mut header = format!("{marker}{:08x}", keys.len());
    containers::propose(db, id, guards, &mut header)?;
    let mut previous = db.prepare_cached(
        "SELECT coalesce(
        (SELECT op FROM orbit_proposals WHERE resource=?1 ORDER BY seq DESC LIMIT 1),
        (SELECT op FROM orbit_versions WHERE resource=?1),?2)",
    )?;
    let mut enqueue =
        db.prepare_cached("INSERT INTO orbit_proposals(resource,op) VALUES(?1,?2)")?;
    for key in keys {
        let parent: String = previous.query_row(params![key, SEED], |r| r.get(0))?;
        header.push_str(&key);
        header.push_str(&parent);
        enqueue.execute(params![key, id])?;
    }
    Ok(header)
}

// Verify the encrypted payload really touches the advertised resources.
// An accepted operation becomes the next parent even when a local schema
// guard needs to retain its content for manual recovery.
pub(super) struct Claims {
    pub keys: Vec<String>,
    pub decks: Vec<i64>,
    pub initial: bool,
    pub verdict: Verdict,
}

pub(super) fn verify(
    secret: &[u8],
    body: &str,
    changes: &[Change],
    verdict: Option<Verdict>,
) -> Result<Claims> {
    let verdict = verdict.ok_or(InvalidQuery)?;
    let (header, _) = split(body)?;
    if header.is_empty()
        && verdict == Verdict::Legacy
        && !changes.iter().any(|c| {
            matches!(
                c.table.as_str(),
                "config" | "library" | "orbit_sets" | "orbit_set_cards"
            )
        })
    {
        return Ok(Claims {
            keys: vec![],
            decks: vec![],
            initial: false,
            verdict,
        });
    }
    // Replaying a v1 log must reproduce its original whole-column claims.
    let delta = tag_delta(header);
    let mut decks = vec![];
    let expected = if header.starts_with(containers::MARKER) {
        decks = containers::verify(secret, changes, header)?;
        containers::MARKER
    } else {
        marker(changes, delta)
    };
    let assignment = matches!(expected, ASSIGN | ADD);
    if !header.starts_with(expected)
        || matches!(verdict, Verdict::Staged | Verdict::Legacy)
        || (verdict == Verdict::Rebased && !assignment)
    {
        return Err(InvalidQuery);
    }
    let keys: Vec<_> = resources(secret, changes, delta)?.into_iter().collect();
    let offset = containers::end(header)?;
    if keys.len() * WIDTH + offset != header.len() {
        return Err(InvalidQuery);
    }
    let mut initial = verdict == Verdict::Accepted;
    for (i, key) in keys.iter().enumerate() {
        let start = offset + i * WIDTH;
        if &header[start..start + 32] != key {
            return Err(InvalidQuery);
        }
        initial &= &header[start + 32..start + WIDTH] == SEED;
    }
    Ok(Claims {
        keys,
        decks,
        initial,
        verdict,
    })
}

// Parent comparisons must happen against the live prefix, even when
// verification ran on a background thread.
pub(super) fn confirm(
    db: &Connection,
    id: &str,
    body: &str,
    claims: &Claims,
    staged: bool,
) -> Result<()> {
    if matches!(claims.verdict, Verdict::Legacy | Verdict::Conflict) {
        return Ok(());
    }
    let offset = containers::end(body)?;
    if offset != START {
        containers::confirm(db, id, body)?;
    }
    // The staged path advances the ordinary keys in a single INSERT.
    if staged {
        return Ok(());
    }
    let mut get = db.prepare_cached("SELECT op FROM orbit_versions WHERE resource=?1")?;
    let mut put = db.prepare_cached("INSERT OR REPLACE INTO orbit_versions VALUES(?1,?2)")?;
    for (i, key) in claims.keys.iter().enumerate() {
        let start = offset + i * WIDTH;
        if claims.verdict == Verdict::Accepted {
            let last: Option<String> = get.query_row([key], |r| r.get(0)).optional()?;
            if last.as_deref().unwrap_or(SEED) != &body[start + 32..start + WIDTH] {
                return Err(InvalidQuery);
            }
        }
        put.execute(params![key, id])?;
    }
    Ok(())
}
