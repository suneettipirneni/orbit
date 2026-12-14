//! There are three row images. The sender edited before into after. The
//! receiver has current, including all earlier accepted peer operations.
//!
//! ```text
//! before     [front A, back X]
//! after      [front B, back X]   sender changed the first field
//! current    [front A, back Y]   peer changed the second field
//! merged     [front B, back Y]
//! ```
//!
//! A different edit of the same field cannot be resolved by column order.
//! Return None to let reconcile retain the entire operation. Special cases
//! below must match the resources claimed in versions/resources.rs. For
//! example, deck totals accumulate even though a schedule is conditional.

use super::{review, review_decks, rows::Change};
use serde_json::Value;

// None means retain the entire operation as a conflict. In particular, never
// install the revlog or deck counts of a rejected schedule transition.
pub fn merge(change: &Change, current: &Value, rebased: bool, tag_delta: bool) -> Option<Value> {
    if matches!(change.table.as_str(), "orbit_sets" | "orbit_set_cards") {
        return super::sets::merge(change, current);
    }
    let base = &change.before;
    let next = &change.after;
    // A confirmed preference replaces the effective value even when a
    // device has materialized Anki's default with different local metadata.
    if current == base || matches!(change.table.as_str(), "config" | "library") {
        return Some(next.clone());
    }
    if next.is_null()
        || current == next && !matches!(change.table.as_str(), "revlog" | "decks" | "cards")
    {
        return Some(next.clone());
    }
    // A duplicate registration must preserve the first spelling and any
    // catalog preferences already changed on another device.
    if tag_delta && change.table == "tags" && base.is_null() && current.is_array() {
        return Some(current.clone());
    }
    if !base.is_array() || !current.is_array() {
        return None;
    }
    let mut result = current.clone();
    let ignore: &[usize] = match change.table.as_str() {
        "notes" => {
            let old = base[6].as_str()?.split('\u{1f}').collect::<Vec<_>>();
            let new = next[6].as_str()?.split('\u{1f}').collect::<Vec<_>>();
            let mut fields = current[6].as_str()?.split('\u{1f}').collect::<Vec<_>>();
            if old.len() != new.len()
                || new.len() != fields.len()
                || current[2] != base[2]
                || next[2] != base[2]
            {
                return None;
            }
            for i in 0..old.len() {
                if new[i] != old[i] {
                    if fields[i] != old[i] && fields[i] != new[i] {
                        return None;
                    }
                    fields[i] = new[i];
                }
            }
            result[6] = fields.join("\u{1f}").into();
            if tag_delta {
                result[5] =
                    super::tags::merge(base[5].as_str()?, next[5].as_str()?, current[5].as_str()?)
                        .into();
                &[3, 4, 5, 6]
            } else {
                &[3, 4, 6]
            }
        }
        "decks" => {
            if next[4] != base[4] {
                // A compact row misses the full-row equality shortcut above.
                // Keep exact counter bytes on undo, and apply only the delta
                // when a peer has edited this deck in the meantime.
                result[4] = if base[5].is_object()
                    && (0..5).all(|i| base[i] == current[i])
                    && review_decks::kind_matches(&base[5], &current[5])
                {
                    next[4].clone()
                } else {
                    review::deck_progress(&base[4], &next[4], &current[4])?
                };
            }
            &[2, 3, 4]
        }
        "cards" => {
            if review::changed_schedule(base, current) && review::changed_schedule(base, next) {
                return None;
            }
            &[4, 5]
        }
        _ => return None,
    };
    let stamp = if change.table == "cards" {
        4
    } else if change.table == "notes" {
        3
    } else {
        2
    };
    for i in 0..base.as_array()?.len() {
        if ignore.contains(&i) || next[i] == base[i] {
            continue;
        }
        // A server-approved scalar assignment replaces exactly its own
        // property. Preserve intervening deck totals and card schedules.
        let assigned =
            rebased && matches!((change.table.as_str(), i), ("decks", 1) | ("cards", 16));
        if !assigned && current[i] != base[i] && current[i] != next[i] {
            return None;
        }
        result[i] = next[i].clone();
    }
    result[stamp] = next[stamp].clone();
    result[stamp + 1] = next[stamp + 1].clone();
    Some(result)
}
