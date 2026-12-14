//! Attribute an accepted rating to its exact scheduling predecessor.
//! Keep one sealed receipt per card. Older replicas without that proof
//! can still compare ratings but cannot swap their schedules by guesswork.
use super::{decrypt, live, Change, Packet, Preview};
use crate::sync::review::deck_progress;
use rusqlite::{params, Connection, OptionalExtension, Result};
use serde_json::{json, Value};

fn answer(changes: &[Change]) -> Option<&Change> {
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

pub(in crate::sync) fn remember(
    db: &Connection,
    changes: &[Change],
    packet: &Packet,
) -> Result<()> {
    if let Some(entry) = answer(changes) {
        if simple(changes) {
            db.execute(
                "INSERT OR REPLACE INTO orbit_review_heads VALUES(?1,?2,?3)",
                params![entry.after[1].as_i64(), packet.id, packet.body],
            )?;
        }
    }
    Ok(())
}

fn detail(row: &Value) -> Value {
    json!({"rating":row[3],"timestamp":row[0],"milliseconds":row[7],"interval":row[4]})
}

pub(super) fn preview(db: &Connection, changes: &[Change]) -> Result<Option<Preview>> {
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
        let winner = decrypt(db, &packet)?;
        if let Some(accepted) = answer(&winner) {
            if latest == Some(detail(&accepted.after)) && simple(changes) && simple(&winner) {
                result.edits = swap(db, changes, entry, &winner, accepted)?.unwrap_or_default();
            }
        }
    }
    Ok(Some(result))
}

fn swap(
    db: &Connection,
    changes: &[Change],
    entry: &Change,
    winner: &[Change],
    accepted: &Change,
) -> Result<Option<Vec<Change>>> {
    if changes.len() != winner.len() || live(db, accepted)? != accepted.after {
        return Ok(None);
    }
    let mut edits = vec![];
    // Keep separate IDs when timestamps differ. A collision with a third
    // review must leave the current log and all counters untouched.
    if entry.key != accepted.key {
        if !live(db, entry)?.is_null() {
            return Ok(None);
        }
        edits.push(Change {
            table: "revlog".into(),
            key: accepted.key.clone(),
            before: accepted.after.clone(),
            after: Value::Null,
        });
    }
    edits.push(Change {
        table: "revlog".into(),
        key: entry.key.clone(),
        before: live(db, entry)?,
        after: entry.after.clone(),
    });
    for incoming in changes.iter().filter(|c| c.table != "revlog") {
        let Some(prior) = winner
            .iter()
            .find(|c| c.table == incoming.table && c.key == incoming.key)
        else {
            return Ok(None);
        };
        let current = live(db, incoming)?;
        if prior.before != incoming.before
            || !current.is_array()
            || !incoming.after.is_array()
            || !prior.before.is_array()
        {
            return Ok(None);
        }
        let replacement = if incoming.table == "cards" {
            // Equal card images would be coalesced out of the journal,
            // losing the schedule precondition on a later offline replay.
            if current == incoming.after
                || current != prior.after
                || incoming.key[0] != entry.after[1]
            {
                return Ok(None);
            }
            incoming.after.clone()
        } else {
            // Only change the two ratings' contributions. Preserve later
            // study of other cards, deck names and the current day's quota.
            let mut deck = current.clone();
            let Some(progress) = deck_progress(&prior.after[4], &incoming.after[4], &current[4])
            else {
                return Ok(None);
            };
            deck[4] = progress;
            deck
        };
        if current != replacement {
            edits.push(Change {
                table: incoming.table.clone(),
                key: incoming.key.clone(),
                before: current,
                after: replacement,
            });
        }
    }
    Ok(Some(edits))
}
