//! Which edits may survive a stale parent?
//!
//! Suppose both devices start with a blue flag. One sets it to red
//! while the other sets it to green. Replaying the later assignment
//! on top of the earlier one still means "set this flag to green".
//! A grade is different. Its interval depends on the previous schedule.
//! Applying both grades could advance a card twice after one study turn.
//!
//! Use the same classification when sending and receiving. The server
//! orders operations by their public marker. Only a device with the key
//! can check that the actual rows qualify for that marker.

use super::header::{ADD, ASSIGN, DELTA, MAGIC};
use crate::sync::{rows::Change, tags};

pub(super) fn marker(changes: &[Change], allow_delta: bool) -> &'static str {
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

// All other operations need the exact parent, including a tag removal
// that raced with an addition. Otherwise a stale edit could erase a tag
// the author never saw.
pub(super) fn allows_rebase(marker: &str) -> bool {
    matches!(marker, ASSIGN | ADD)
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
