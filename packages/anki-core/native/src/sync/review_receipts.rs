//! Session receipts keep the original timestamp and the immutable operation
//! ID. Only the local owner resolves that pair to a physical history row.
//!
//! A receipt answers "does the answer I gave still count?" after sync.
//! A timestamp alone can point to the wrong answer. Suppose both devices
//! graded the same turn Good at the same millisecond. Only one operation
//! won, even though its visible fields match the losing one.
//!
//! ```text
//! session receipt -> operation ID -> confirmed history placement
//!                                 -> retained alternative
//!                                 -> ownership changed by a restore
//! ```
//!
//! Resolve that identity before reading the row. This also handles an
//! unrelated grade that moved into the same millisecond during replay.

use rusqlite::{params, Connection, Error::InvalidQuery, OptionalExtension, Result};
use serde::Deserialize;
use serde_json::{json, Value};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Rating {
    id: i64,
    card_id: i64,
    rating: i64,
    operation_id: Option<String>,
}

// Called synchronously after AnswerCard, before the owner can run another
// command or retire an echo. A grade that wrote history also sealed exactly
// one packet in the same savepoint. A local-only collection has no outbox.
pub(super) fn receipt(db: &Connection, entry: Rating) -> Result<Value> {
    let live = db
        .prepare_cached("SELECT 1 FROM revlog WHERE id=? AND cid=? AND ease=?")?
        .exists(params![entry.id, entry.card_id, entry.rating])?;
    if !live {
        return Ok(Value::Null);
    }
    if !db.table_exists(Some("temp"), "orbit_local")? {
        return Ok(json!({}));
    }
    let op: String = db
        .prepare_cached("SELECT id FROM orbit_outbox ORDER BY seq DESC LIMIT 1")?
        .query_row([], |r| r.get(0))?;
    Ok(json!({"operationId": op}))
}

// Another pending grade can still occupy a displaced receipt's new
// millisecond. Its confirmed row is durable in the shadow until that
// second grade is replayed. A local undo leaves no covering row.
fn covered(db: &Connection, entry: &Rating, stamp: i64) -> Result<bool> {
    db.prepare_cached(
        "SELECT 1 FROM orbit_shadow s
         JOIN revlog r ON r.id=?1 AND r.cid<>?2
         JOIN cards c ON c.id=?2
         WHERE s.kind='revlog' AND s.k=json_array(?1)
           AND json_extract(s.confirmed,'$[0]')=?1
           AND json_extract(s.confirmed,'$[1]')=?2
           AND json_extract(s.confirmed,'$[3]')=?3",
    )?
    .exists(params![stamp, entry.card_id, entry.rating])
}

// Resolve by operation before inspecting the row. A competing answer may
// match all three of the original timestamp, card and rating. A displaced
// answer may no longer be the latest grade for its card.
pub(super) fn resolve(db: &Connection, entries: Vec<Rating>) -> Result<Value> {
    if entries.len() > 500 {
        return Err(InvalidQuery);
    }
    let mut lookup = if entries.iter().any(|entry| entry.operation_id.is_some())
        && db.table_exists(None, "orbit_review_restores")?
    {
        Some(db.prepare_cached(
            // Follow the visible decision version. A provisional restore may
            // be rolled back or replaced when its ordered echo arrives.
            "SELECT coalesce(r.stamp,s.stamp,?2),
                    CASE WHEN r.op IS NOT NULL THEN 'restored'
                         WHEN d.id IS NOT NULL THEN 'missing'
                         WHEN c.id IS NOT NULL THEN 'conflict'
                         ELSE 'live' END
             FROM (SELECT ?1 AS op) receipt
             LEFT JOIN orbit_review_slots s ON s.op=receipt.op
             LEFT JOIN orbit_conflicts c ON c.id=receipt.op
             LEFT JOIN orbit_resolutions d ON d.id=c.id
             LEFT JOIN orbit_review_restores r ON d.choice='restore' AND r.op=d.id
                AND r.version=d.version AND r.original=?2 AND r.cid=?3
             WHERE NOT EXISTS (
                 SELECT 1 FROM orbit_review_restores x
                 JOIN orbit_resolutions y ON y.id=x.op AND y.version=x.version
                 WHERE x.winner=?1 AND y.choice='restore'
             )
               AND (s.op IS NULL OR (s.original=?2 AND s.cid=?3 AND s.held_by IS NULL))
               AND (EXISTS (SELECT 1 FROM orbit_received WHERE id=?1)
                    OR EXISTS (SELECT 1 FROM orbit_outbox WHERE id=?1))",
        )?)
    } else {
        None
    };
    let mut live = db.prepare_cached(
        "SELECT 1 FROM revlog r JOIN cards c ON c.id=r.cid
         WHERE r.id=? AND r.cid=? AND r.ease=?",
    )?;
    let mut states = Vec::with_capacity(entries.len());
    for entry in entries {
        let location = match (&entry.operation_id, &mut lookup) {
            (Some(op), Some(query)) => query
                .query_row(params![op, entry.id, entry.card_id], |r| {
                    Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))
                })
                .optional()?,
            (Some(_), None) => None,
            (None, _) => Some((entry.id, "live".into())),
        };
        states.push(match location {
            Some((_, state)) if matches!(state.as_str(), "conflict" | "missing") => state,
            Some((id, state)) if live.exists(params![id, entry.card_id, entry.rating])? => state,
            Some((id, _)) if id != entry.id && covered(db, &entry, id)? => "covered".into(),
            _ => "missing".into(),
        });
    }
    Ok(json!({ "states": states }))
}
