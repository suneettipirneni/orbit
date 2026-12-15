//! Open a paired collection on the same SQLite connection as the scheduler.
//! Schema, migrations, identity checks and temporary capture triggers must
//! succeed together. If any step fails, dropping this transaction rolls
//! back the setup before the host can accept a new grade.
//!
//!    durable tables   -> still here after a restart
//!    temporary state  -> rebuild for each opened connection

mod inspection;
pub(super) use inspection::{inspect, ReplicaState};

use super::{
    conflicts, edit_commands, grade_commands, large_reviews, local_changes, review_time,
    rows::TABLES, sets,
};
use ring::digest;
use rusqlite::{Connection, Error::InvalidQuery, Result};
use serde_json::{json, Value};

// Store a key fingerprint on disk. The key itself and capture triggers are
// connection-local and must be installed again after each open.
pub(super) fn enable(db: &Connection, secret: &str, seed: &[sets::SavedSet]) -> Result<Value> {
    let key = hex::decode(secret).map_err(|_| InvalidQuery)?;
    if key.len() != 32 || db.query_row("SELECT ver FROM col", [], |r| r.get::<_, i64>(0))? != 18 {
        return Err(InvalidQuery);
    }
    let identity = hex::encode(digest::digest(&digest::SHA256, &key));
    let tx = db.unchecked_transaction()?;
    // Repeat under the same transaction as installation. A host's
    // earlier inspection is only for reporting a helpful recovery message.
    if matches!(inspect(&tx)?, ReplicaState::Incomplete) {
        return Err(InvalidQuery);
    }
    tx.execute_batch(include_str!("schema.sql"))?;
    local_changes::install(&tx)?;
    review_time::install(&tx)?;
    grade_commands::install(&tx)?;
    edit_commands::install(&tx)?;
    sets::install(&tx)?;
    if !seed.is_empty() {
        if tx.query_row("SELECT EXISTS(SELECT 1 FROM orbit_stream)", [], |row| {
            row.get::<_, bool>(0)
        })? {
            return Err(InvalidQuery);
        }
        sets::seed(&tx, seed)?;
    }
    tx.execute(
        "INSERT OR IGNORE INTO orbit_stream VALUES(1,?1,0)",
        [&identity],
    )?;
    if tx.query_row("SELECT identity FROM orbit_stream", [], |r| {
        r.get::<_, String>(0)
    })? != identity
    {
        return Err(InvalidQuery);
    }
    tx.execute("DELETE FROM orbit_local", [])?;
    tx.execute("INSERT INTO orbit_local VALUES(1,?1)", [key])?;
    crate::queue_time::Queue::Collection.install(&tx)?;
    crate::queue_time::Queue::SavedFiles.install(&tx)?;
    crate::checkpoint::Stream::Collection.install(&tx)?;
    large_reviews::install(&tx)?;
    conflicts::install(&tx)?;
    conflicts::install_receipts(&tx)?;
    for table in TABLES {
        table.install(&tx)?
    }
    // The paired owner writes several indexes per grade and per echo.
    // Spread automatic checkpoints over about 12 MiB at Anki's 4 KiB
    // page size. Leave commit durability and custom host settings intact.
    if tx.pragma_query_value(None, "wal_autocheckpoint", |r| r.get::<_, i64>(0))? == 1000 {
        tx.pragma_update_and_check(None, "wal_autocheckpoint", 3072, |_| Ok(()))?;
    }
    tx.commit()?;
    status(db)
}

pub(super) fn status(db: &Connection) -> Result<Value> {
    db.query_row(
        "SELECT cursor, (SELECT count(*) FROM orbit_outbox),
         (SELECT count(*) FROM orbit_open_conflicts) FROM orbit_stream",
        [],
        |r| {
            Ok(json!({
                "cursor":r.get::<_,i64>(0)?,
                "pending":r.get::<_,i64>(1)?,
                "conflicts":r.get::<_,i64>(2)?
            }))
        },
    )
}
