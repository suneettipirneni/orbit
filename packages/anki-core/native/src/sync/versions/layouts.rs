//! A field's position only has meaning within one layout of a note type.
//! Consider two devices starting with Front="x" and Back="x".
//!
//! ```text
//! Mac swaps the fields     Back="x"   Front="x"   no text has changed
//! phone edits slot 1       Front="x"  Back="y"    still using old order
//! ```
//!
//! A text comparison alone would put "y" on the front. Use one opaque
//! generation per note type. A text write checks that generation and joins
//! its running history. A layout replacement must have seen that history.
//! Whichever arrives second is kept for comparison. Two ordinary edits
//! can still use the same generation and edit different fields in parallel.
//!
//! Deck lifetime uses the same two clocks. The key namespace is different
//! so that a note type and deck with the same numeric ID remain independent.

use super::containers::{Guards, ENTER, REPLACE};
use crate::sync::rows::Change;
use anki_proto::notetypes::notetype::field::Config;
use prost::Message;
use ring::hmac;
use rusqlite::{Connection, Error::InvalidQuery, OptionalExtension, Result};
use serde_json::Value;
use std::collections::BTreeMap;

pub(in crate::sync) fn resource(secret: &[u8], id: i64) -> String {
    let key = hmac::Key::new(hmac::HMAC_SHA256, secret);
    let digest = hmac::sign(&key, format!("Orbit/field-layout/v1/{id}").as_bytes());
    hex::encode(&digest.as_ref()[..16])
}

fn field_id(row: &Value) -> Result<Option<i64>> {
    let bytes = hex::decode(row[3].as_str().ok_or(InvalidQuery)?).map_err(|_| InvalidQuery)?;
    Ok(Config::decode(bytes.as_slice())
        .map_err(|_| InvalidQuery)?
        .id)
}

// Some older fields have no Anki ID. A rename can be the only visible
// trace of a move on those collections. Treat it conservatively. A font
// or pin change alone does not invalidate an offline answer.
fn replaced(old: &Value, new: &Value) -> Result<bool> {
    Ok(old.is_null()
        || new.is_null()
        || old[2] != new[2]
        || (old[3] != new[3] && field_id(old)? != field_id(new)?))
}

pub(in crate::sync) fn dependencies(changes: &[Change]) -> Result<BTreeMap<i64, &'static str>> {
    let mut types = BTreeMap::new();
    for change in changes {
        let (old, new) = (&change.before, &change.after);
        match change.table.as_str() {
            "fields" if replaced(old, new)? => {
                types.insert(change.key[0].as_i64().ok_or(InvalidQuery)?, REPLACE);
            }
            // A conversion reads the old layout and writes into the new
            // one. Tag-only edits and deletions do not assign field text.
            "notes" if !new.is_null() && (old[6] != new[6] || old[2] != new[2]) => {
                for row in [old, new] {
                    if !row.is_null() {
                        types
                            .entry(row[2].as_i64().ok_or(InvalidQuery)?)
                            .or_insert(ENTER);
                    }
                }
            }
            _ => {}
        }
    }
    Ok(types)
}

pub(super) fn collect(secret: &[u8], changes: &[Change], guards: &mut Guards) -> Result<bool> {
    let types = dependencies(changes)?;
    let guarded = !types.is_empty();
    for (id, kind) in types {
        // None means this guard has no deck to refresh on publication.
        guards.insert(resource(secret, id), (kind, None));
    }
    Ok(guarded)
}

// The key identifies the note type without exposing its numeric ID.
// The value is the generation that a new local edit would actually see.
pub(in crate::sync) fn visible(db: &Connection, key: &str) -> Result<Option<String>> {
    db.prepare_cached("SELECT confirmed FROM orbit_shadow WHERE kind='layout' AND k=?1")?
        .query_row([key], |r| r.get(0))
        .optional()
}

// Checking the live generation again when the inbox opens protects a
// decision made weeks after the conflict. A pending local change to the
// layout also matters because the editor already shows the new order.
pub(in crate::sync) fn current(
    db: &rusqlite::Connection,
    body: &str,
    changes: &[Change],
) -> Result<bool> {
    use super::{containers, header};
    let secret = crate::sync::packet::secret(db)?;
    let mut types = Guards::new();
    if !collect(&secret, changes, &mut types)? {
        return Ok(true);
    }
    let (prefix, _) = header::split(body)?;
    let expected: BTreeMap<_, _> = header::guards(prefix)?
        .map(|guard| (guard.key, guard.expected))
        .collect();
    for (key, (kind, _)) in types {
        let life = format!("g:{key}");
        let parent = expected.get(key.as_str()).copied().unwrap_or(header::SEED);
        if kind != ENTER
            || visible(db, &key)?.is_some()
            || containers::version(db, &life)? != parent
            || db
                .prepare_cached("SELECT 1 FROM orbit_proposals WHERE resource=?1")?
                .exists([life])?
        {
            return Ok(false);
        }
    }
    Ok(true)
}

// Packets sealed by an older client have no layout clock. Their original
// log prefix has no layout versions either, so replay stays unchanged.
// If a returning device uploads old bytes AFTER the first replacement,
// the relay cannot detect the stale slot. All readers must retain that
// edit instead of guessing what a position meant. Use confirmed versions
// only. Local proposals would give two readers different answers.
pub(in crate::sync) fn superseded(db: &Connection, body: &str, changes: &[Change]) -> Result<bool> {
    if body.starts_with(super::header::LAYOUT) {
        return Ok(false);
    }
    let types = dependencies(changes)?;
    if types.is_empty() {
        return Ok(false);
    }
    let secret = crate::sync::packet::secret(db)?;
    for (id, kind) in types {
        let key = resource(&secret, id);
        let clock = if kind == REPLACE {
            format!("m:{key}")
        } else {
            format!("g:{key}")
        };
        if super::containers::version(db, &clock)? != super::header::SEED {
            return Ok(true);
        }
    }
    Ok(false)
}
