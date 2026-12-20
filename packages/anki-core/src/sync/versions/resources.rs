//! Deterministic opaque resource keys shared by proposal and verification.
//!
//! Choose identities at the granularity at which edits can safely merge.
//!
//! ```text
//! note   -> field 0, field 1, individual tag memberships
//! card   -> schedule, flag
//! import -> identity claims in addition to changed rows
//! ```
//!
//! Splitting a schedule into its individual columns would let two grades
//! consume one turn. Claiming a whole note would unnecessarily reject edits
//! to its other fields. Keep domain names and ordinals stable across builds
//! because they are inputs to the keyed identity seen by the relay.

use super::Change;
use crate::sync::{review, tags};
use ring::hmac;
use rusqlite::{Error::InvalidQuery, Result};
use std::collections::BTreeSet;

// The same imported note can receive different row IDs on two devices.
// Claim both sides of an identity change, leaving regular field edits
// independent so two peers can still update different fields offline.
fn changed_guids(change: &Change) -> impl Iterator<Item = &str> {
    let mut values = [None, None];
    if change.table == "notes" && change.before[1] != change.after[1] {
        values = [change.before[1].as_str(), change.after[1].as_str()];
    }
    values.into_iter().flatten().filter(|guid| !guid.is_empty())
}

pub(in crate::sync) fn tracks_guids(changes: &[Change]) -> bool {
    changes
        .iter()
        .any(|change| changed_guids(change).next().is_some())
}

// Each paired device has the same secret. HMAC turns a description into
// a repeatable label using that secret. Derive a key for this one purpose
// so these labels have their own namespace within the collection.
//
// Imagine the Mac edits the front and the phone edits the back of note 17.
// The letters below stand for 16-byte labels, shown as hex on the wire.
//
//   input on either device    label the server can compare
//   field/0/[17]  --------->  F
//   field/1/[17]  --------->  B
//   field/0/[18]  --------->  X
//
// If two edits to F cite the same starting version, the first one
// accepted changes that version. The relay retains the second edit as
// a conflict. An edit to B can proceed independently. The relay learns
// which labels repeat. The question and answer stay encrypted.
// Using the field text in the label would break this property. Changing
// the text would give the same field a new label on every edit.
fn version_key(secret: &[u8]) -> hmac::Key {
    let derived = hmac::sign(
        &hmac::Key::new(hmac::HMAC_SHA256, secret),
        b"Orbit/versions/v1",
    );
    hmac::Key::new(hmac::HMAC_SHA256, derived.as_ref())
}

fn resource(key: &hmac::Key, domain: &str, ordinal: usize, row: impl std::fmt::Display) -> String {
    let data = format!("{domain}/{ordinal}/{row}");
    let token = hmac::sign(key, data.as_bytes());
    hex::encode(&token.as_ref()[..16])
}

// Look up exactly this card's queued schedule writes without opening
// unrelated packets, including when the device has been offline for weeks.
pub(in crate::sync) fn schedule_resource(secret: &[u8], row: &str) -> String {
    resource(&version_key(secret), "schedule", 0, row)
}

// A change to deck statistics must never reserve the deck name or a
// different card's schedule. Use one resource per editable note field.
pub(super) fn keys(
    secret: &[u8],
    changes: &[Change],
    delta: bool,
    identities: bool,
    scoped: bool,
) -> Result<BTreeSet<String>> {
    let key = version_key(secret);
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
        if identities {
            for guid in changed_guids(change) {
                let data = format!("note-guid/{}", hex::encode(guid));
                let token = hmac::sign(&key, data.as_bytes());
                result.insert(hex::encode(&token.as_ref()[..16]));
            }
        }
        let mut reserve = |domain: &str, ordinal: usize| {
            result.insert(resource(&key, domain, ordinal, &change.key));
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
                // The notes table packs all the fields into one string.
                // Column 6 is that string (see rows.rs). Split it at
                // Anki's unit separator, preserving even empty answers.
                // Use the longer length so removing a trailing field
                // claims its former position as well as adding one does.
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
                // A conversion can keep identical strings and still
                // change the meaning of every slot. Claim every position
                // on both sides, including empty trailing fields.
                let converted = scoped && old.is_array() && new.is_array() && old[2] != new[2];
                for i in 0..before.len().max(after.len()) {
                    if converted || before.get(i) != after.get(i) {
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
