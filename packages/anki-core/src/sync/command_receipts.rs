//! A reply can disappear between the collection and its caller even
//! when there is no network sync. Keep the proof beside the write.
//!
//!   local only -> TEMP receipt -> usable until eviction or close
//!   paired     -> main receipt -> survives restart and outbox retirement
//!
//! Both inserts run inside Anki's savepoint. A rejected command must
//! never leave proof of success. A local receipt must never add state to
//! an Anki file, travel in an export or turn a local profile into a replica.

use super::replica::{inspect, ReplicaState};
use rusqlite::{Connection, Error::InvalidQuery, Result};

#[derive(Clone, Copy)]
pub(super) enum Kind {
    Edit,
    Grade,
}

pub(super) struct Store {
    kind: Kind,
    pub(super) paired: bool,
}

impl Store {
    pub(super) fn open(db: &Connection, kind: Kind) -> Result<Self> {
        let paired = db.table_exists(Some("temp"), "orbit_local")?;
        if !paired && !matches!(inspect(db)?, ReplicaState::Local) {
            // A reopened replica without its capture triggers cannot
            // accept local-only writes. Wait for its key and enrollment.
            return Err(InvalidQuery);
        }
        Ok(Self { kind, paired })
    }

    // Only these fixed identifiers may enter SQL. Qualify the schema
    // so a temporary table can never hide a paired profile's receipts.
    pub(super) fn table(&self) -> &'static str {
        match (self.kind, self.paired) {
            (Kind::Edit, true) => "main.orbit_edit_commands",
            (Kind::Grade, true) => "main.orbit_grade_commands",
            (Kind::Edit, false) => "temp.orbit_session_edits",
            (Kind::Grade, false) => "temp.orbit_session_grades",
        }
    }

    pub(super) fn exists(&self, db: &Connection) -> Result<bool> {
        match self.table().strip_prefix("temp.") {
            Some(name) => db.table_exists(Some("temp"), name),
            None => Ok(true),
        }
    }

    pub(super) fn prepare_insert(&self, db: &Connection) -> Result<()> {
        if self.paired {
            return Ok(());
        }
        // Allocate on first save. Keep 127 earlier commands plus this
        // one, independently for grades and edits. The order is local
        // insertion order, even if two tabs save in one millisecond.
        let columns = match self.kind {
            Kind::Edit => "kind TEXT NOT NULL, fingerprint BLOB NOT NULL, path TEXT",
            Kind::Grade => {
                "stamp INTEGER NOT NULL, cid INTEGER NOT NULL,
                rating INTEGER NOT NULL, step INTEGER NOT NULL, op TEXT CHECK(op IS NULL)"
            }
        };
        let table = self.table();
        db.execute_batch(&format!(
            "CREATE TABLE IF NOT EXISTS {table}(ticket TEXT PRIMARY KEY, {columns});
             DELETE FROM {table} WHERE rowid IN (
                 SELECT rowid FROM {table} ORDER BY rowid DESC LIMIT -1 OFFSET 127
             );"
        ))
    }
}
