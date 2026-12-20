//! A card's schedule and its history are committed as a unit by apply.rs.
//! Deck counters are a projection of just one study day. Rejecting a late
//! answer because that projection has advanced would lose a valid review.
//!
//! Imagine studying different cards on two devices in the same deck. Both
//! start with 10 reviews today. Both devices now show 11. Replacing one
//! total with the other would drop a review. Apply each change to the count
//! for the relevant day instead.
//!
//! ```text
//! Mac       10 -> 11    contributes +1
//! phone     10 -> 11    contributes +1
//! together  10 + 1 + 1  gives 12
//! ```
//!
//! Two grades of the SAME turn are different. Only the winning schedule
//! contributes to the total. The server decides which one wins before the
//! replica applies this arithmetic.

use anki_proto::decks::deck::Common;
use prost::Message;
use serde_json::Value;

pub(super) fn decode(value: &Value) -> Option<Common> {
    Common::decode(hex::decode(value.as_str()?).ok()?.as_slice()).ok()
}

pub fn deck_progress(base: &Value, next: &Value, current: &Value) -> Option<Value> {
    let before = decode(base)?;
    let after = decode(next)?;
    let mut deck = decode(current)?;
    anki::decks::orbit::apply_daily_delta(&before, &after, &mut deck)?;
    // Expansion state and add-on fields can change independently of study.
    if before.study_collapsed != after.study_collapsed {
        deck.study_collapsed = after.study_collapsed;
    }
    if before.browser_collapsed != after.browser_collapsed {
        deck.browser_collapsed = after.browser_collapsed;
    }
    if before.other != after.other {
        if deck.other != before.other && deck.other != after.other {
            return None;
        }
        deck.other = after.other;
    }
    Some(hex::encode_upper(deck.encode_to_vec()).into())
}

// These are the schedule columns in the schema-18 card projection. Even
// identical grades on two offline devices must consume the turn only once.
pub fn changed_schedule(base: &Value, row: &Value) -> bool {
    (6..=15).chain([17]).any(|i| row[i] != base[i])
}

// A review decision may race a different card in the same deck. Only
// the comparison's daily progress delta can move onto that newer row.
// Preserve its name, timestamps, expansion state and unrelated totals.
pub fn correct_deck(before: &Value, after: &Value, live: &Value) -> Option<Value> {
    if !before.is_array()
        || !after.is_array()
        || !live.is_array()
        || !super::review_decks::kind_matches(&before[5], &live[5])
        || [0, 1, 2, 3, 5]
            .iter()
            .any(|&i: &usize| before[i] != after[i])
    {
        return None;
    }
    let mut result = live.clone();
    result[4] = deck_progress(&before[4], &after[4], &live[4])?;
    Some(result)
}

// Flags have their own server version. A schedule replacement must
// carry the current flag forward without claiming it in the journal.
// Changes of card identity, deck, template or schedule still block it.
pub fn correct_schedule(before: &Value, after: &Value, live: &Value) -> Option<Value> {
    if !before.is_array()
        || !after.is_array()
        || !live.is_array()
        || (0..4).any(|i| before[i] != live[i] || before[i] != after[i])
        || before[16] != after[16]
        || changed_schedule(before, live)
        || !changed_schedule(before, after)
    {
        return None;
    }
    let mut result = after.clone();
    result[16] = live[16].clone();
    Some(result)
}
