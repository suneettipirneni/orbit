//! A scheduling preset is shared by all decks assigned to it. It can be
//! renamed without touching a single card. Conversely, saving a new target
//! retention can change thousands of schedules and history rows at once.
//! A stale part of either save must reject the entire operation.
//!
//! Two different checks protect a custom preset P.
//!
//!   rename P           -> compare the last edit of P
//!   assign deck D to P -> compare the last assignment of D and enter P
//!   delete P           -> compare the last edit of P and close P
//!
//! "Enter" and "close" use the same admission history as decks. Two
//! different decks can join P concurrently. Removing P must account for
//! both, otherwise a deck on the other device could point to a missing
//! preset. The relay sees only keyed IDs and predecessor operations.

use super::containers::{Guards, Parent, CREATE, ENTER, REMOVE};
use crate::sync::rows::Change;
use anki_proto::decks::deck::{kind_container::Kind, KindContainer};
use prost::Message;
use ring::hmac;
use rusqlite::{Error::InvalidQuery, Result};
use serde_json::Value;
use std::collections::BTreeSet;

pub(super) fn resource(secret: &[u8], domain: &str, id: i64) -> String {
    let key = hmac::Key::new(hmac::HMAC_SHA256, secret);
    let digest = hmac::sign(&key, format!("Orbit/{domain}/v1/{id}").as_bytes());
    hex::encode(&digest.as_ref()[..16])
}

// Anki stores the preset ID inside a protobuf alongside the description
// and deck limits. A description edit must not claim an assignment.
// Filtered decks borrow the original card's settings and have no preset.
pub(in crate::sync) fn assigned(row: &Value) -> Result<Option<i64>> {
    if row.is_null() {
        return Ok(None);
    }
    let bytes = hex::decode(row[5].as_str().ok_or(InvalidQuery)?).map_err(|_| InvalidQuery)?;
    from_kind(&bytes)
}

pub(in crate::sync) fn from_kind(bytes: &[u8]) -> Result<Option<i64>> {
    match KindContainer::decode(bytes).map_err(|_| InvalidQuery)?.kind {
        Some(Kind::Normal(deck)) => Ok(Some(deck.config_id)),
        Some(Kind::Filtered(_)) => Ok(None),
        None => Err(InvalidQuery),
    }
}

pub(super) fn collect(
    secret: &[u8],
    changes: &[Change],
    guards: &mut Guards,
) -> Result<BTreeSet<String>> {
    let mut keys = BTreeSet::new();
    for change in changes {
        let (old, new) = (&change.before, &change.after);
        match change.table.as_str() {
            "deck_config" => {
                let id = change.key[0].as_i64().ok_or(InvalidQuery)?;
                keys.insert(resource(secret, "preset", id));
                if old.is_null() != new.is_null() {
                    // A copy can create and assign a preset in one save.
                    // Creation takes precedence regardless of row order.
                    let kind = if old.is_null() { CREATE } else { REMOVE };
                    guards.insert(
                        resource(secret, "preset-life", id),
                        (kind, Some(Parent::Preset(id))),
                    );
                }
            }
            "decks" if old[5] != new[5] => {
                let before = assigned(old)?;
                let after = assigned(new)?;
                // The built-in default (1) is permanent. Creating an
                // ordinary deck needs only its existing deck guard.
                if before == after
                    || (before.is_none() && after == Some(1))
                    || (after.is_none() && before == Some(1))
                {
                    continue;
                }
                let deck = change.key[0].as_i64().ok_or(InvalidQuery)?;
                keys.insert(resource(secret, "deck-preset", deck));
                // An assignment cannot outlive its deck either. Register
                // on an existing deck just as a new card would.
                if old.is_array() && new.is_array() {
                    guards
                        .entry(super::containers::resource(secret, deck))
                        .or_insert((ENTER, Some(Parent::Deck(deck))));
                }
                if let Some(id) = after.filter(|id| *id != 1) {
                    guards
                        .entry(resource(secret, "preset-life", id))
                        .or_insert((ENTER, Some(Parent::Preset(id))));
                }
            }
            _ => {}
        }
    }
    Ok(keys)
}
