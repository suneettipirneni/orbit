//! A card's schedule and its history are committed as a unit by apply.rs.
//! Deck counters are a projection of just one study day. Rejecting a late
//! answer because that projection has advanced would lose a valid review.
use anki_proto::decks::deck::Common;
use prost::Message;
use serde_json::Value;

fn decode(value: &Value) -> Option<Common> {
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
