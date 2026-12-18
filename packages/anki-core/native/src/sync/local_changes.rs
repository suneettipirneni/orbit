//! One worker command may run several Anki transactions. Collect their
//! invalidations inside the same savepoints as the outbox writes, including
//! edits which don't add an undo step. Only the local owner sees these keys.
//!
//! Invalidation means "this saved result may be out of date". It is only
//! a hint for local views to reread. The encrypted outbox separately tracks
//! what another device must receive. Draining these hints after a command
//! therefore cannot acknowledge an upload or lose a queued edit.

use super::rows::Change;
use rusqlite::{Connection, Result};
use serde_json::{json, Value};

pub(super) fn install(db: &Connection) -> Result<()> {
    db.execute_batch(
        "CREATE TEMP TABLE IF NOT EXISTS orbit_local_changes(k TEXT PRIMARY KEY) WITHOUT ROWID;
         DELETE FROM orbit_local_changes;",
    )
}

pub(super) fn record(db: &Connection, changes: &[Change]) -> Result<()> {
    // Membership references cards without changing their scheduling.
    // Even a very large set needs only one shelf refresh. Keep the note
    // GUIDs off the bridge and let mixed scheduling edits fall through.
    if changes
        .iter()
        .all(|c| matches!(c.table.as_str(), "orbit_sets" | "orbit_set_cards"))
    {
        db.execute(
            "INSERT OR IGNORE INTO orbit_local_changes VALUES('library')",
            [],
        )?;
        return Ok(());
    }
    // An import needs one conservative refresh. Never send thousands of
    // card IDs back over the native bridge or expose tag and search names.
    const LIMIT: usize = 64;
    let count: usize = db
        .prepare_cached("SELECT count(*) FROM orbit_local_changes")?
        .query_row([], |r| r.get(0))?;
    let mut insert = db.prepare_cached("INSERT OR IGNORE INTO orbit_local_changes VALUES(?)")?;
    if count + changes.len() > LIMIT {
        insert.execute(["collection"])?;
        return Ok(());
    }
    for change in changes {
        let name = change.table.as_str();
        let key = match name {
            "orbit_sets" | "orbit_set_cards" => "library".to_owned(),
            "library" | "tags" | "config" => name.to_owned(),
            _ => format!("{name}:{}", change.key),
        };
        insert.execute([key])?;
    }
    Ok(())
}

// Drain only after the owner has finished the command. Incoming replication
// writes don't run the local capture hook and cannot echo as fresh edits.
pub(super) fn take(db: &Connection) -> Result<Value> {
    let mut read = db.prepare_cached("SELECT k FROM orbit_local_changes")?;
    let keys = read
        .query_map([], |r| r.get::<_, String>(0))?
        .collect::<Result<Vec<_>>>()?;
    if !keys.is_empty() {
        db.prepare_cached("DELETE FROM orbit_local_changes")?
            .execute([])?;
    }
    Ok(json!(keys))
}
