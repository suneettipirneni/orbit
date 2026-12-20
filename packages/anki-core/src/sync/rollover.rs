//! A buried card is hidden until the next study day. Two devices can
//! independently notice the same boundary, even if neither has a network.
//! Restoring the queue is conditional on the schedule they saw, but does
//! not consume a turn. The next grade still names the original parent.
//!
//! ```text
//!   relay receives             schedule head     visible queue
//!   bury P                           P              buried
//!   Mac wakes (P)                    P              new
//!   phone wakes (P)                  P              new
//!   phone grades G (P)               G              learn
//!   tablet wakes late (P)            G              learn
//! ```
//!
//! The relay sees one opaque claim. It cannot check what the encrypted
//! edit does, so every replica checks that the only difference is exactly
//! the queue Anki would restore. Explicit unbury, suspend and undo remain
//! ordinary edits that advance the schedule head.

use super::rows::Change;
use rusqlite::{Error::InvalidQuery, Result};
use serde_json::Value;

#[derive(Clone, Copy, PartialEq)]
pub(super) enum Intent {
    Edit,
    RestoreQueue,
}

const QUEUE: usize = 7;

// Mirror the pinned scheduler's restore_queue_from_type. A learning
// card's due value is either Unix seconds or a study day number. Those
// go into different queues. Suspension (-1) has no automatic end.
fn restored_queue(card: &Value) -> Option<i64> {
    if !matches!(card[QUEUE].as_i64()?, -2 | -3) {
        return None;
    }
    match card[6].as_i64()? {
        0 => Some(0),
        2 => Some(2),
        1 | 3 => Some(if card[8].as_i64()? > 1_000_000_000 {
            1
        } else {
            3
        }),
        _ => None,
    }
}

pub(super) fn validate(changes: &[Change]) -> Result<()> {
    let [change] = changes else {
        return Err(InvalidQuery);
    };
    let target = restored_queue(&change.before).ok_or(InvalidQuery)?;
    if change.table != "cards"
        || change.after[QUEUE].as_i64() != Some(target)
        || (0..18).any(|i| i != QUEUE && change.before[i] != change.after[i])
    {
        return Err(InvalidQuery);
    }
    Ok(())
}

// Start from the confirmed row. A peer may have moved or flagged the
// card, restored it already, or deleted it. Never recreate a missing row.
pub(super) fn apply(base: &Value, rejected: bool) -> Value {
    let mut result = base.clone();
    if !rejected {
        if let Some(queue) = restored_queue(base) {
            result[QUEUE] = queue.into();
        }
    }
    result
}

// A peer can explicitly suspend a still-buried card before seeing our
// restore. Both rows then refer to the same schedule head. Compare that
// edit against the queue the author saw, preserving every other column.
// A flag edit alone must leave the restored queue in place.
pub(super) fn before_schedule_edit(before: &Value, current: &Value) -> Option<Value> {
    if current[QUEUE].as_i64()? != restored_queue(before)? {
        return None;
    }
    let mut row = current.clone();
    row[QUEUE] = before[QUEUE].clone();
    Some(row)
}
