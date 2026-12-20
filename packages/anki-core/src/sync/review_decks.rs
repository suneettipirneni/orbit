//! A review updates deck counters in common (column 4). The adjacent kind
//! blob (column 5) can contain an entire deck description. Keep a digest of
//! unchanged metadata inside the ciphertext so a restore can still verify
//! the original deck without resending its contents on every answer.
//!
//! Grading a card can touch its deck and every parent deck. Copying each
//! unchanged description twice into every review would make a tiny counter
//! change cost as much as the deck's content. A digest acts as a fingerprint
//! for comparison. It can prove a match but cannot reconstruct a description.
//! Only compact the outgoing copy and preserve the full local rows.

use super::rows::Change;
use ring::digest::{digest, SHA256};
use rusqlite::{Error::InvalidQuery, Result};
use serde_json::{json, Value};

fn review_or_restore(changes: &[Change], projected: bool) -> bool {
    projected
        || (changes
            .first()
            .is_some_and(|c| c.table == "orbit_resolutions" && c.after[1] == "restore")
            && changes.iter().any(|c| c.table == "revlog"))
}

// Both trigger preimages and live rows use SQLite hex()'s uppercase text.
fn reference(kind: &str) -> Value {
    json!({"kindHash": hex::encode(digest(&SHA256, kind.as_bytes()))})
}

// Only called after journaling full preimages. Neither SQLite nor the
// optimistic shadow ever stores these references in place of deck data.
pub(super) fn compact(changes: &mut [Change], projected: bool) -> bool {
    if !review_or_restore(changes, projected) {
        return false;
    }
    let mut compacted = false;
    for deck in changes.iter_mut().filter(|c| c.table == "decks") {
        let Some(kind) = deck.before[5].as_str() else {
            continue;
        };
        if kind.len() > 128 && deck.before[5] == deck.after[5] {
            let hash = reference(kind);
            deck.before[5] = hash.clone();
            deck.after[5] = hash;
            compacted = true;
        }
    }
    compacted
}

// Reject half references, unmarked substitutions and attempts to assign a
// digest as a new value. Earlier payloads always carry both full blobs.
pub(super) fn validate(changes: &[Change], projected: bool, marked: bool) -> Result<()> {
    let mut found = false;
    for deck in changes.iter().filter(|c| c.table == "decks") {
        let before = &deck.before[5];
        let after = &deck.after[5];
        if !before.is_object() && !after.is_object() {
            continue;
        }
        let hash = before["kindHash"].as_str().ok_or(InvalidQuery)?;
        if !marked
            || before != after
            || before.as_object().map(|v| v.len()) != Some(1)
            || hash.len() != 64
            || !hash.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
        {
            return Err(InvalidQuery);
        }
        found = true;
    }
    if marked != found || (marked && !review_or_restore(changes, projected)) {
        return Err(InvalidQuery);
    }
    Ok(())
}

pub(super) fn kind_matches(expected: &Value, live: &Value) -> bool {
    expected == live
        || (expected.is_object()
            && live
                .as_str()
                .is_some_and(|kind| reference(kind) == *expected))
}
