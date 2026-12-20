//! Attribute an accepted rating to its exact scheduling predecessor.
//! Keep one sealed receipt per card. Older replicas without that proof
//! can still compare ratings but cannot swap their schedules by guesswork.
//!
//! A matching rating is insufficient evidence for a swap. The card might
//! have been reviewed again with that same rating. Find the operation that
//! still owns today's schedule, then check that the proposed alternative
//! started from the same earlier state. If either fact is missing, show
//! the comparison but leave automatic restoration unavailable.

use super::{branches::Step, decrypt, live, restore, Change, Packet, Preview};
use crate::sync::{review::changed_schedule, versions::single_claim};
use rusqlite::{params, Connection, OptionalExtension, Result};
use serde_json::{json, Value};

pub(super) fn answer(changes: &[Change]) -> Option<&Change> {
    changes.iter().find(|c| {
        c.table == "revlog" && c.before.is_null() && matches!(c.after[3].as_i64(), Some(1..=4))
    })
}

fn simple(changes: &[Change]) -> bool {
    changes
        .iter()
        .all(|c| matches!(c.table.as_str(), "revlog" | "decks" | "cards"))
        && changes.iter().filter(|c| c.table == "revlog").count() == 1
        && changes.iter().filter(|c| c.table == "cards").count() == 1
        && changes.iter().any(|c| c.table == "decks")
}

// A combined operation (sibling burial, suspension, leech tagging)
// cannot be replaced by restoring only its graded card.
pub(super) fn review_card(changes: &[Change]) -> Option<&Change> {
    let entry = answer(changes)?;
    let card = changes.iter().find(|c| c.table == "cards")?;
    (simple(changes)
        && card.key[0] == entry.after[1]
        && card.before.is_array()
        && card.after.is_array()
        && changed_schedule(&card.before, &card.after))
    .then_some(card)
}

pub(in crate::sync) fn remember(
    db: &Connection,
    changes: &[Change],
    packet: &Packet,
) -> Result<()> {
    if let Some(entry) = answer(changes) {
        if simple(changes) {
            db.prepare_cached("INSERT OR REPLACE INTO orbit_review_heads VALUES(?1,?2,?3)")?
                .execute(params![entry.after[1].as_i64(), packet.id, packet.body])?;
        }
    }
    Ok(())
}

fn detail(row: &Value) -> Value {
    json!({"rating":row[3],"timestamp":row[0],"milliseconds":row[7],"interval":row[4]})
}

// Review timestamps are device clocks. A previous grade may have a
// higher timestamp than the operation that actually owns this schedule.
// Also check the local working copy to respect a pending answer or undo.
fn current(db: &Connection, packet: &Packet, winner: &[Change], log: &Change) -> Result<bool> {
    let Some((schedule, _)) = single_claim(&packet.body)? else {
        return Ok(false);
    };
    let Some(card) = review_card(winner) else {
        return Ok(false);
    };
    Ok(db
        .prepare_cached("SELECT 1 FROM orbit_versions WHERE resource=?1 AND op=?2")?
        .exists(params![schedule, packet.id])?
        && live(db, log)? == log.after
        && !changed_schedule(&card.after, &live(db, card)?))
}

pub(super) fn preview(db: &Connection, steps: &[Step]) -> Result<Option<Preview>> {
    let changes = &steps.last().ok_or(rusqlite::Error::InvalidQuery)?.changes;
    let Some(entry) = answer(changes) else {
        return Ok(None);
    };
    let cid = entry.after[1]
        .as_i64()
        .ok_or(rusqlite::Error::InvalidQuery)?;
    let latest = db
        .query_row(
            "SELECT id,ease,time,ivl FROM revlog
         WHERE cid=?1 AND ease BETWEEN 1 AND 4 ORDER BY id DESC LIMIT 1",
            [cid],
            |r| {
                Ok(json!({
                    "timestamp":r.get::<_,i64>(0)?,
                    "rating":r.get::<_,i64>(1)?,
                    "milliseconds":r.get::<_,i64>(2)?,
                    "interval":r.get::<_,i64>(3)?
                }))
            },
        )
        .optional()?;
    // A short plain-text identifier is more useful than a numeric card ID.
    // Do not render the template or load its attachments to list conflicts.
    let caption = db
        .query_row(
            "SELECT substr(CAST(n.sfld AS TEXT),1,160)
         FROM cards c JOIN notes n ON n.id=c.nid WHERE c.id=?1",
            [cid],
            |row| row.get::<_, String>(0),
        )
        .optional()?;
    let mut result = Preview {
        view: json!({
            "kind":"review","subject":cid.to_string(),"caption":caption,
            "current":latest,"retained":detail(&entry.after),"fields":[]
        }),
        edits: vec![],
    };
    if steps.len() > 1 {
        let ratings = steps
            .iter()
            .map(|step| {
                let entry = answer(&step.changes).ok_or(rusqlite::Error::InvalidQuery)?;
                Ok(detail(&entry.after))
            })
            .collect::<Result<Vec<_>>>()?;
        result.view["retainedReviews"] = json!(ratings);
    }
    let receipt = db
        .query_row(
            "SELECT id,body FROM orbit_review_heads WHERE cid=?1",
            [cid],
            |r| {
                Ok(Packet {
                    id: r.get(0)?,
                    body: r.get(1)?,
                })
            },
        )
        .optional()?;
    if let Some(packet) = receipt {
        let mut winner = decrypt(db, &packet)?;
        // The receipt keeps the original timestamp. Resolve its physical
        // key before checking the live row or offering a replacement.
        let stamp: Option<i64> = db
            .prepare_cached("SELECT stamp FROM orbit_review_slots WHERE op=?1")?
            .query_row([&packet.id], |r| r.get(0))
            .optional()?;
        if let Some(stamp) = stamp {
            if let Some(entry) = winner.iter_mut().find(|c| c.table == "revlog") {
                entry.key[0] = stamp.into();
                entry.after[0] = stamp.into();
            }
        }
        if let Some(accepted) = answer(&winner) {
            if current(db, &packet, &winner, accepted)? {
                result.view["current"] = detail(&accepted.after);
                result.edits =
                    restore::swap(db, steps, &packet, &winner, accepted)?.unwrap_or_default();
            }
        }
    }
    Ok(Some(result))
}
