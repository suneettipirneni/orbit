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
    let day = deck.last_day_studied.max(after.last_day_studied);
    // Only contributions to the newest day belong in its quota. This
    // handles both day rollover and undo of the first answer on a new day.
    let combine = |field: fn(&Common) -> i32| {
        let on_day = |value: &Common| {
            if value.last_day_studied == day {
                field(value)
            } else {
                0
            }
        };
        on_day(&deck).checked_add(on_day(&after).checked_sub(on_day(&before))?)
    };
    let new = combine(|d| d.new_studied)?;
    let review = combine(|d| d.review_studied)?;
    let time = combine(|d| d.milliseconds_studied)?;
    deck.new_studied = new;
    deck.review_studied = review;
    deck.milliseconds_studied = time;
    deck.last_day_studied = day;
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
