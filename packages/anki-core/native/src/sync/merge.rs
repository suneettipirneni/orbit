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
//! Suppose a Basic note starts as ["Star?", "Sun"]. The Mac changes
//! the front to "Closest star?" and the phone changes the back to
//! "The Sun". Neither has downloaded the other edit yet.
//!
//!   Mac uploads first     relay accepts the front at position 41
//!   phone uploads second  relay accepts the back at position 42
//!
//! The phone's packet still contains the *old* front. Copying the
//! entire packet over position 41 would undo the Mac edit. Instead,
//! compare the phone's before and after values to find what it wrote.
//! Apply only that difference to the confirmed row through position 41.
//! Both devices should end up with ["Closest star?", "The Sun"].
//!
//! The relay already checked the opaque field versions. This function
//! runs on a device with the key, after reconcile.rs has ruled out a
//! rejected operation. It cannot turn a server rejection into a win.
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
    // A queued pre-v6 preset deletion carries no preset version. A
    // different confirmed definition means the sender never saw an
    // intervening save, even if neither side rescheduled any cards.
    if change.table == "deck_config" && next.is_null() && !current.is_null() {
        return None;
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
    let prior_queue = if change.table == "cards" && review::changed_schedule(base, next) {
        super::rollover::before_schedule_edit(base, current)
    } else {
        None
    };
    let current = prior_queue.as_ref().unwrap_or(current);
    let mut result = current.clone();
    let ignore: &[usize] = match change.table.as_str() {
        "notes" => {
            let old = base[6].as_str()?.split('\u{1f}').collect::<Vec<_>>();
            let new = next[6].as_str()?.split('\u{1f}').collect::<Vec<_>>();
            let mut fields = current[6].as_str()?.split('\u{1f}').collect::<Vec<_>>();
            // Positions only mean the same thing if the note type
            // (column 2) and number of fields still match. Field zero
            // might be "Question" on one type and "Hint" on another.
            if old.len() != new.len()
                || new.len() != fields.len()
                || current[2] != base[2]
                || next[2] != base[2]
            {
                return None;
            }
            // Start with the receiver's confirmed fields. For each one:
            //
            //   sender left it alone       keep the receiver's value
            //   receiver has the old text  install the sender's change
            //   receiver has the new text  both agree
            //   receiver has a third text  preserve the edit for comparison
            //
            // No database writes happen inside this loop. If the last
            // field is ambiguous, discard the tentative first fields too.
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
    // Modification time and Anki's update sequence number sit next
    // to each other at different offsets in each table. They describe
    // the write. Neither decides whose edit wins, so a phone with a
    // fast clock cannot claim the other device's version of a field.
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
