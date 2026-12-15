//! A reply can disappear between the collection and its editor even
//! when there is no network sync. Keep the proof beside the write.
//!
//!   local only -> TEMP receipt -> usable until eviction or close
//!   paired     -> main receipt -> survives restart and outbox retirement
//!
//! Both inserts run inside Anki's edit savepoint. A rejected edit must
//! never leave proof of success. A local receipt must never add state to
//! an Anki file, travel in an export or turn a local profile into a replica.

use super::super::replica::{inspect, ReplicaState};
use rusqlite::{Connection, Error::InvalidQuery, Result};

pub(super) enum Store {
    Session,
    Paired,
}

impl Store {
    pub(super) fn open(db: &Connection) -> Result<Self> {
        if db.table_exists(Some("temp"), "orbit_local")? {
            Ok(Self::Paired)
        } else if matches!(inspect(db)?, ReplicaState::Local) {
            Ok(Self::Session)
        } else {
            // A reopened replica without its capture triggers cannot
            // accept a local-only edit. Wait for the key and enrollment.
            Err(InvalidQuery)
        }
    }

    pub(super) fn table(&self) -> &'static str {
        match self {
            Self::Session => "temp.orbit_session_edits",
            Self::Paired => "main.orbit_edit_commands",
        }
    }

    pub(super) fn exists(&self, db: &Connection) -> Result<bool> {
        match self {
            Self::Session => db.table_exists(Some("temp"), "orbit_session_edits"),
            Self::Paired => Ok(true),
        }
    }

    pub(super) fn prepare_insert(&self, db: &Connection) -> Result<()> {
        if matches!(self, Self::Session) {
            // Only allocate on the first save. Keep 127 earlier edits
            // plus this one. Row IDs give a stable order even when two
            // tabs save during the same millisecond.
            db.execute_batch(
                "CREATE TEMP TABLE IF NOT EXISTS orbit_session_edits(
                    ticket TEXT PRIMARY KEY, kind TEXT NOT NULL, fingerprint BLOB NOT NULL, path TEXT
                );
                DELETE FROM temp.orbit_session_edits WHERE rowid IN (
                    SELECT rowid FROM temp.orbit_session_edits ORDER BY rowid DESC LIMIT -1 OFFSET 127
                );",
            )?;
        }
        Ok(())
    }
}
