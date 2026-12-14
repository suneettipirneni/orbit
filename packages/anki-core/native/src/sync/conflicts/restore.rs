//! Swap one accepted grade for a causally linked sequence. No scheduler
//! reruns or device clocks participate. Reuse the saved schedule and each
//! grade's original revlog row, preserving work on every other card.
use super::{
    branches::Step,
    live,
    reviews::{answer, review_card},
    Change, Packet,
};
use crate::sync::{
    review::{correct_schedule, deck_progress},
    versions::single_claim,
};
use rusqlite::{params, Connection, Error::InvalidQuery, Result};
use serde_json::Value;
use std::collections::BTreeSet;

pub(super) fn swap(
    db: &Connection,
    steps: &[Step],
    receipt: &Packet,
    winner: &[Change],
    accepted: &Change,
) -> Result<Option<Vec<Change>>> {
    let Some(prior) = review_card(winner) else {
        return Ok(None);
    };
    let Some((schedule, parent)) = single_claim(&receipt.body)? else {
        return Ok(None);
    };
    // Even a byte-identical schedule after a later undo is a different
    // turn. Both proposals must start at the same confirmed predecessor.
    let live_card = live(db, prior)?;
    if !db
        .prepare_cached("SELECT 1 FROM orbit_versions WHERE resource=?1 AND op=?2")?
        .exists(params![schedule, receipt.id])?
        || live(db, accepted)? != accepted.after
    {
        return Ok(None);
    }

    let mut expected = &prior.before;
    let mut predecessor = parent;
    let mut edits = vec![];
    let mut times = BTreeSet::new();
    for step in steps {
        let Some(card) = review_card(&step.changes) else {
            return Ok(None);
        };
        if single_claim(&step.packet.body)? != Some((schedule, predecessor))
            || step.changes.len() != winner.len()
            || card.key != prior.key
            || card.before != *expected
        {
            return Ok(None);
        }
        expected = &card.after;
        predecessor = &step.packet.id;

        // A shared timestamp is safe only if replacing the winner itself.
        // Never overwrite the log of an unrelated card or an earlier step.
        let entry = answer(&step.changes).ok_or(InvalidQuery)?;
        let mut time = entry.key[0].as_i64().ok_or(InvalidQuery)?;
        let mut replacement = Change {
            table: entry.table.clone(),
            key: entry.key.clone(),
            before: Value::Null,
            after: entry.after.clone(),
        };
        loop {
            replacement.key[0] = time.into();
            replacement.after[0] = time.into();
            let before = live(db, &replacement)?;
            if (replacement.key == accepted.key || before.is_null()) && times.insert(time) {
                replacement.before = before;
                break;
            }
            time = time.checked_add(1).ok_or(InvalidQuery)?;
        }
        edits.push(replacement);
    }
    if !times.contains(&accepted.key[0].as_i64().ok_or(InvalidQuery)?) {
        edits.push(Change {
            table: accepted.table.clone(),
            key: accepted.key.clone(),
            before: accepted.after.clone(),
            after: Value::Null,
        });
    }
    // Without a schedule difference capture could omit the mandatory
    // schedule claim and a concurrent review could be overwritten.
    let Some(replacement) = correct_schedule(&prior.after, expected, &live_card) else {
        return Ok(None);
    };
    edits.push(Change {
        table: prior.table.clone(),
        key: prior.key.clone(),
        before: live_card,
        after: replacement,
    });
    for deck in winner.iter().filter(|c| c.table == "decks") {
        let before = live(db, deck)?;
        let Some(after) = replace_progress(&before, deck, steps) else {
            return Ok(None);
        };
        if before != after {
            edits.push(Change {
                table: deck.table.clone(),
                key: deck.key.clone(),
                before,
                after,
            });
        }
    }
    Ok(Some(edits))
}

fn replace_progress(live: &Value, winner: &Change, steps: &[Step]) -> Option<Value> {
    if !live.is_array() || live[5] != winner.after[5] {
        return None;
    }
    // Subtract just the winning answer, then add each step's own delta.
    // The phone may have studied other cards between these steps, and
    // crossing a study day must not copy yesterday's totals into today.
    let mut result = live.clone();
    let mut common = deck_progress(&winner.after[4], &winner.before[4], &live[4])?;
    for step in steps {
        let deck = step
            .changes
            .iter()
            .find(|c| c.table == "decks" && c.key == winner.key)?;
        if deck.before[5] != live[5] || deck.after[5] != live[5] {
            return None;
        }
        common = deck_progress(&deck.before[4], &deck.after[4], &common)?;
    }
    result[4] = common;
    Some(result)
}
