//! A relay cannot inspect encrypted payloads. The first new write
//! therefore raises the minimum for the entire collection, atomically with
//! its cursor. Polls, duplicate receipts and failed batches never raise it.
//!
//! An installed binary and a collection's required reader version can
//! differ during a rolling upgrade.
//!
//! ```text
//! v5 data -> v6 reader polls      -> v5 still allowed
//!         -> v6 operation commits -> v5 receives 426 before replay
//! ```
//!
//! Persisting the floor prevents a restart from re-admitting an older
//! writer. Media has no collection protocol and retains its own timeline.

use rusqlite::Connection;

pub use crate::protocol::CURRENT;

// The watch channel publishes both values together. An older idle reader
// must recheck compatibility after waking and before appending any edits.
#[derive(Clone, Copy)]
pub struct Head {
    pub cursor: i64,
    pub minimum: Option<u8>,
}

impl Head {
    pub fn accepts(self, protocol: Option<u8>) -> bool {
        match (self.minimum, protocol) {
            (None, None) => true, // independent media stream
            (Some(min), Some(version)) => (min..=CURRENT).contains(&version),
            _ => false,
        }
    }
}

pub fn install(db: &Connection) -> rusqlite::Result<()> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS collection_format (
            singleton INTEGER PRIMARY KEY CHECK(singleton=1),
            minimum INTEGER NOT NULL CHECK(minimum>=2)
         ) STRICT;
         INSERT OR IGNORE INTO collection_format VALUES(1,2);",
    )
}

pub fn minimum(db: &Connection) -> rusqlite::Result<u8> {
    db.query_row(
        "SELECT minimum FROM collection_format WHERE singleton=1",
        [],
        |row| row.get(0),
    )
}

pub fn advance(db: &Connection, version: u8) -> rusqlite::Result<()> {
    db.execute(
        "UPDATE collection_format SET minimum=?1 WHERE minimum<?1",
        [version],
    )?;
    Ok(())
}
