//! Inspect durable pairing evidence before creating or migrating any tables.
//! The file containing the key lives outside SQLite. A restore may recover
//! either half, so neither the file nor a table name alone proves ownership.
//!
//!    reserved objects     identity + position     outbox     result
//!    none                 absent                  absent     local
//!    present              valid                   present    paired
//!    present              anything else                      incomplete
//!
//! In particular, creating an empty outbox on a damaged copy would make
//! unsent grades look uploaded. Inserting a replacement cursor at zero
//! would replay already applied history. Stop before doing either.
//! Temporary triggers and tables belong to the open connection and are
//! deliberately excluded from this check.

use rusqlite::{Connection, Result};
use serde::Serialize;

#[derive(Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub(in crate::sync) enum ReplicaState {
    Local,
    Paired { cursor: i64 },
    Incomplete,
}

pub(in crate::sync) fn inspect(db: &Connection) -> Result<ReplicaState> {
    let (reserved, required) = db.query_row(
        "SELECT count(*), count(*) FILTER (
            WHERE type='table' AND name IN ('orbit_stream','orbit_outbox')
         ) FROM main.sqlite_schema WHERE name GLOB 'orbit_*'",
        [],
        |row| Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?)),
    )?;
    if reserved == 0 {
        return Ok(ReplicaState::Local);
    }
    if required != 2 {
        return Ok(ReplicaState::Incomplete);
    }
    // A damaged table can also have lost its singleton constraint. Accept
    // exactly one position. The key itself is verified during enable().
    let cursor: Option<i64> = db.query_row(
        "SELECT CASE WHEN count(*)=1 AND singleton=1 AND
            typeof(cursor)='integer' AND cursor>=0 AND
            typeof(identity)='text' AND length(identity)=64 AND
            identity NOT GLOB '*[^a-f0-9]*' THEN cursor END
         FROM main.orbit_stream",
        [],
        |row| row.get(0),
    )?;
    Ok(match cursor {
        Some(cursor) => ReplicaState::Paired { cursor },
        None => ReplicaState::Incomplete,
    })
}
