//! Translate one local save into ordered uploads and read them back in
//! bounded pages. Pages are temporary. An encrypted operation stays here
//! until apply.rs processes its own position in the server's history.
//!
//! ```text
//!    journal     one local transaction
//!       |        choose independent operations
//!       v
//!    outbox      [A] [B] [C] ...       durable, in commit order
//!       |        read a page            no deletion
//!       v
//!    transport   retry A and B          same IDs and bytes each time
//! ```
//!
//! The same upload may appear in several requests. Only the ordered
//! echo proves all earlier edits have been incorporated into the replica.

use super::{
    fragments,
    packet::{seal, Packet},
    rollover::Intent,
    rows::Change,
};
use rusqlite::{params, Connection, Error::InvalidQuery, Result};
use serde_json::{json, Value};

// The foreground host only needs to know whether to interrupt an idle
// long poll. Reading one index entry avoids loading encrypted packets or
// counting the entire backlog after a long period offline.
pub(super) fn has_pending(db: &Connection) -> Result<bool> {
    db.query_row("SELECT EXISTS(SELECT 1 FROM orbit_outbox)", [], |row| {
        row.get(0)
    })
}

pub(super) fn save(db: &Connection, changed: &mut [Change], intent: Intent) -> Result<()> {
    // Let independent preferences rebase separately. If a preset or card
    // changed too, retain the original all-or-nothing scheduling operation.
    // A stale restore for one card must never block a different card.
    if intent == Intent::RestoreQueue || changed.iter().all(|c| c.table == "config") {
        for change in changed {
            enqueue(db, std::slice::from_mut(change), intent)?;
        }
    } else {
        enqueue(db, changed, intent)?;
    }
    Ok(())
}

fn enqueue(db: &Connection, changes: &mut [Change], intent: Intent) -> Result<()> {
    let packet = seal(db, changes, intent)?;
    if packet.body.len() > fragments::SIZE && super::review_time::eligible(changes) {
        super::large_reviews::save(db, &packet.id, changes)?;
    }
    if changes
        .first()
        .is_some_and(|c| c.table == "orbit_resolutions")
    {
        super::conflicts::index_restore(db, &packet, changes)?;
    }
    let inserted = db.execute(
        "INSERT INTO orbit_outbox(id,body,queued_at) VALUES(?1,?2,unixepoch())",
        params![packet.id, packet.body],
    )?;
    // Do not commit a local change that a later sync cannot discover.
    if inserted != 1 {
        return Err(rusqlite::Error::InvalidQuery);
    }
    Ok(())
}

// Bound reads as well as requests. A large import stays one outbox entry
// until the last authenticated fragment is echoed and applied.
// A successful upload can be many pages ahead of its ordered echo.
// Read past that exact row without removing it. If the anchor is missing
// (in particular a fragment ID), wait for replay instead of guessing a
// position. An incomplete import must never be overtaken by later writes.
pub(super) fn pending(db: &Connection, limit: usize, after: Option<&str>) -> Result<Value> {
    if !(1..=256).contains(&limit) {
        return Err(InvalidQuery);
    }
    let mut stmt = db.prepare_cached(
        "SELECT seq,id,octet_length(body),CASE WHEN octet_length(body)<=?1 THEN body END
         FROM orbit_outbox WHERE seq > CASE WHEN ?3 IS NULL THEN 0
           ELSE (SELECT seq FROM orbit_outbox WHERE id=?3 AND octet_length(body)<=?1) END
         ORDER BY seq LIMIT ?2",
    )?;
    let mut batch = vec![];
    let budget = if limit > 64 { 512 * 1024 } else { 256 * 1024 };
    let mut bytes = 0;
    let mut rows = stmt.query(params![fragments::SIZE, limit, after])?;
    while let Some(row) = rows.next()? {
        let size: usize = row.get(2)?;
        if size > fragments::SIZE {
            if batch.is_empty() {
                batch.push(fragments::next(db, "main", row.get(0)?, row.get(1)?)?);
            }
            break;
        }
        if bytes + size > budget {
            break;
        }
        bytes += size;
        batch.push(Packet {
            id: row.get(1)?,
            body: row.get(3)?,
        });
    }
    let (cursor, checkpoint) = crate::checkpoint::Stream::Collection.current(db)?;
    Ok(json!({"packets":batch,"cursor":cursor,"checkpoint":checkpoint}))
}

// A grade can finish locally before its upload even starts. The queue
// length cannot prove that this particular operation reached the relay.
// Look up the logical ID from the command receipt in one SQLite snapshot.
//
//   local commit     send / lost reply / part 1     final echo committed
//   outbox X   ------------ still X ----------------> received X at 42
//
// apply.rs records X even for a retained alternative. The cursor proves
// delivery, not which grade won or whether another device has read it.
// Use the original ID, never the separate transport ID of a fragment.
pub(super) fn upload_status(db: &Connection, id: &str) -> Result<Value> {
    if id.len() != 24
        || !id
            .bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
    {
        return Err(InvalidQuery);
    }
    let (pending, cursor) = db
        .prepare_cached(
            "SELECT EXISTS(SELECT 1 FROM orbit_outbox WHERE id=?1),
                    (SELECT cursor FROM orbit_received WHERE id=?1)",
        )?
        .query_row([id], |row| {
            Ok((row.get::<_, bool>(0)?, row.get::<_, Option<i64>>(1)?))
        })?;
    match (pending, cursor) {
        (true, None) => Ok(json!({"operationId": id, "state": "pending"})),
        (false, Some(n)) if n > 0 => {
            Ok(json!({"operationId": id, "state": "recorded", "cursor": n}))
        }
        (false, None) => Ok(json!({"operationId": id, "state": "unknown"})),
        _ => Err(InvalidQuery),
    }
}
