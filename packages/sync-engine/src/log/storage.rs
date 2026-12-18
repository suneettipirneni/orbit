//! File-backed entry points for hosts that do not manage connections.
//! Archive writers can also inspect a standalone copy without starting a
//! live log. Opening it as a writer could migrate and repair the very
//! checkpoint mismatch the backup was meant to detect.

use super::{head, Log};
use crate::policy::Rules;
use rusqlite::{Connection, Result};
use std::path::Path;

impl crate::blob::BlobHistory {
    /// Bind the server's preview limit to the log at startup. The caller
    /// can request a file by opaque label but cannot raise this limit.
    pub fn open(&self, root: &Path) -> Result<Log> {
        let mut log = Log::open_media(root.join(self.database))?;
        log.preview_bytes = self.preview_bytes;
        Ok(log)
    }
}

impl Log {
    /// Validate the application declaration before touching the filesystem.
    pub fn open_schema(path: impl AsRef<Path>, schema: &crate::schema::Schema) -> Result<Self> {
        Self::open_collection(path, schema.rules())
    }

    /// Only the host chooses where encrypted recovery blocks live.
    pub fn open_schema_with_archive(
        path: impl AsRef<Path>,
        schema: &crate::schema::Schema,
        root: &Path,
    ) -> Result<Self> {
        let db = Connection::open(path)?;
        db.execute_batch("PRAGMA trusted_schema=OFF")?;
        Self::attach_archive(&db, root)?;
        Self::new(db, schema.rules())
    }

    pub fn open_collection(path: impl AsRef<Path>, rules: Rules) -> Result<Self> {
        Self::new(Connection::open(path)?, rules)
    }

    pub fn open_media(path: impl AsRef<Path>) -> Result<Self> {
        Self::media(Connection::open(path)?)
    }

    /// Compare the last operation to the last recorded history digest.
    /// This checks the tail only. The caller owns the frozen snapshot and
    /// is responsible for checking file integrity before archiving it.
    pub fn backup_position(copy: &Connection) -> Result<i64> {
        let cursor = head(copy)?;
        let checkpoint: Option<i64> =
            copy.query_row("SELECT max(cursor) FROM checkpoints", [], |row| row.get(0))?;
        if checkpoint != Some(cursor) {
            return Err(rusqlite::Error::SqliteFailure(
                rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_CORRUPT),
                Some("Log and checkpoint positions disagree.".into()),
            ));
        }
        Ok(cursor)
    }
}
