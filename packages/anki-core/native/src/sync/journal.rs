//! Outbound changes are part of Anki's savepoint. Returning an error here
//! rolls the user's edit back too, so no successful grade can miss the outbox.
//!
//! Three representations of a row can coexist during an offline session.
//!
//! ```text
//! before first edit       A    saved as the initial confirmed shadow
//! after two local edits   C    visible to the scheduler
//! queued changes       A->B, B->C    two sealed operations in order
//! ```
//!
//! Within one savepoint repeated updates collapse to a single before/after
//! pair. Across savepoints they must remain distinct. Incrementing pending
//! without replacing the confirmed value lets reconciliation process a
//! peer operation that the server ordered before either local edit.

use super::{
    fragments, library,
    packet::{seal, Packet},
    rollover::Intent,
    rows::{Change, TABLES},
};
use rusqlite::{params, Connection, Error::InvalidQuery, Result};
use serde_json::{json, Value};

// Triggers save the first preimage of each touched row. Read final values
// only once at commit to coalesce repeated edits and discard no-ops.
pub(super) fn capture(db: &Connection) -> Result<()> {
    collect(db, false)
}

pub(super) fn capture_observed(db: &Connection) -> Result<()> {
    collect(db, true)
}

fn collect(db: &Connection, observe: bool) -> Result<()> {
    let mut intent = Intent::Edit;
    let mut changed: Vec<Change> = vec![];
    let mut attachments = std::collections::BTreeSet::new();
    let mut stmt = db.prepare_cached("SELECT kind,k,prior FROM orbit_touched ORDER BY rowid")?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let table: String = row.get(0)?;
        // Only the automatic day boundary sets this transaction-local
        // marker. A person explicitly unburying a card is a normal edit.
        if table == "rollover" {
            intent = Intent::RestoreQueue;
            continue;
        }
        let k: String = row.get(1)?;
        let prior: Option<String> = row.get(2)?;
        let before: Value =
            serde_json::from_str(prior.as_deref().unwrap_or("null")).map_err(|_| InvalidQuery)?;
        let after = TABLES
            .iter()
            .find(|t| t.name == table)
            .ok_or(InvalidQuery)?
            .read(db, &k)?;
        // A linked restore can replace a grade with an identical history
        // row. Preserve its position in the sequence for receipt ownership.
        let restored = table == "revlog"
            && changed
                .first()
                .is_some_and(|c| c.table == "orbit_resolutions");
        if before == after && !restored {
            continue;
        }
        if table == "notes" && before[6] != after[6] {
            if let Some(fields) = after[6].as_str() {
                crate::media::snapshot::references(fields, &mut attachments);
            }
        }
        let key: Value = serde_json::from_str(&k).map_err(|_| InvalidQuery)?;
        if table == "config" {
            let group = key[0].as_str().ok_or(InvalidQuery)?;
            if library::MAPS.contains(&group) {
                library::capture(group, &before, &after, &mut changed)?;
                continue;
            }
            if !super::settings::changed(&key, &before, &after)? {
                continue;
            }
        }
        changed.push(Change {
            table,
            key,
            before,
            after,
        });
    }
    drop(rows);
    db.execute("DELETE FROM orbit_touched", [])?;
    if changed.is_empty() {
        return Ok(());
    }
    if observe {
        super::local_changes::record(db, &changed)?;
    }
    let mut shadow = db.prepare_cached(
        "INSERT INTO orbit_shadow VALUES(?1,?2,?3,1)
        ON CONFLICT(kind,k) DO UPDATE SET pending=pending+1",
    )?;
    for change in &changed {
        shadow.execute(params![
            change.table,
            change.key.to_string(),
            change.before.to_string()
        ])?;
    }
    // Let independent preferences rebase separately. If a preset or card
    // changed too, retain the original all-or-nothing scheduling operation.
    // A stale restore for one card must never block a different card.
    if intent == Intent::RestoreQueue || changed.iter().all(|c| c.table == "config") {
        for change in &mut changed {
            enqueue(db, std::slice::from_mut(change), intent)?;
        }
    } else {
        enqueue(db, &mut changed, intent)?;
    }
    crate::media::snapshot::save(db, attachments)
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
                batch.push(fragments::next(db, row.get(0)?, row.get(1)?)?);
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
