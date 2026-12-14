//! Shared by incoming grade reconciliation and the native undo stack.
//! Project only the difference attributable to this grade onto the live deck.
use super::DeckCommon;

pub fn apply_daily_delta(
    before: &DeckCommon,
    after: &DeckCommon,
    deck: &mut DeckCommon,
) -> Option<()> {
    let day = deck.last_day_studied.max(after.last_day_studied);
    // Only contributions to the newest day belong in its quota. This
    // handles both day rollover and undo of the first answer on a new day.
    let combine = |field: fn(&DeckCommon) -> i32| {
        let on_day = |value: &DeckCommon| {
            if value.last_day_studied == day {
                field(value)
            } else {
                0
            }
        };
        on_day(deck).checked_add(on_day(after).checked_sub(on_day(before))?)
    };
    let new = combine(|d| d.new_studied)?;
    let review = combine(|d| d.review_studied)?;
    let time = combine(|d| d.milliseconds_studied)?;
    deck.new_studied = new;
    deck.review_studied = review;
    deck.milliseconds_studied = time;
    deck.last_day_studied = day;
    Some(())
}
