//! Stock Anki backs up the entire SQLite file. On a paired collection
//! that includes private undo images, encrypted packets, device receipts
//! and the identity that would make a restored copy look enrolled.
//!
//! Live database + WAL --> SQLite backup --> private temporary copy
//!       |                                           |
//!   keep studying                       strip, verify, vacuum
//!                                                   |
//!                                       ordinary Anki archive
//!
//! Never drop tables on the live connection, even inside a rollback.
//! Keep the snapshot alive until the archive writer finishes reading it.

#[path = "orbit_replacement.rs"]
mod replacement;

use crate::prelude::*;
use crate::storage::{SchemaVersion, SqliteStorage};
use rusqlite::Connection;
use tempfile::{NamedTempFile, TempPath};

fn contains_replica_data(db: &Connection) -> Result<bool> {
    Ok(db.query_row(
        "SELECT EXISTS(SELECT 1 FROM main.sqlite_schema WHERE name GLOB 'orbit_*')",
        [],
        |row| row.get(0),
    )?)
}

impl SqliteStorage {
    // Queued row images and confirmed shadows use schema 18. A stock
    // conversion understands only Anki's own tables. Converting those
    // alone could silently change what an unsent operation refers to.
    pub(crate) fn orbit_require_unpaired_schema(&self) -> Result<()> {
        require!(
            !contains_replica_data(&self.db)?,
            "Orbit Sync cannot convert a linked database in place. Use a compatible Orbit version or export a separate copy."
        );
        Ok(())
    }
}

impl Collection {
    pub(crate) fn orbit_portable_snapshot(&self, legacy: bool) -> Result<Option<TempPath>> {
        if !contains_replica_data(&self.storage.db)? {
            return Ok(None);
        }

        // Copy through the open connection. A checkpoint can leave newer
        // commits in the WAL while a library reader holds an older view.
        let path = NamedTempFile::new()?.into_temp_path();
        self.storage.db.backup("main", &path, None)?;
        // Use Anki's collation for the indexes VACUUM has to rebuild.
        let copy = SqliteStorage::open_or_create(&path, &self.tr, self.server, false)?;
        copy.db.execute_batch("PRAGMA trusted_schema=OFF;")?;
        copy.db.execute_batch(include_str!("strip-replica.sql"))?;
        require!(
            !contains_replica_data(&copy.db)?,
            "Unrecognized Orbit data in collection. Export stopped."
        );
        // DROP alone can leave old rows on unused pages. Rebuild the
        // file before passing bytes to the archive compressor.
        copy.db.execute_batch("VACUUM")?;
        let version = if legacy {
            SchemaVersion::V11
        } else {
            SchemaVersion::V18
        };
        copy.close(Some(version))?;
        Ok(Some(path))
    }
}
