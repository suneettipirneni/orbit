//! Two ways to lose a pending grade without touching a single card row
//!
//!   Anki full download  -> replaces the open database
//!   .colpkg restore     -> replaces a file while the backend is closed
//!
//! Row triggers cannot intercept either operation. Anki normal sync
//! also uses a different version history, and a full upload can copy
//! private tables. Only independent, unpaired profiles may use those
//! paths. Exporting a sanitized archive is still supported.

use super::contains_replica_data;
use crate::prelude::*;
use rusqlite::{Connection, OpenFlags};
use std::io::ErrorKind;
use std::path::Path;

// A partial restore may leave only the pairing file or media journal.
// Even a dangling link is evidence. A permissions error must stop the
// operation instead of being interpreted as "no such file".
fn present(path: &Path) -> Result<bool> {
    match path.symlink_metadata() {
        Ok(_) => Ok(true),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error.into()),
    }
}

fn require_local_profile(path: &Path) -> Result<()> {
    if let Some(folder) = path.parent() {
        for marker in ["orbit-sync.json", "orbit-media"] {
            require!(
                !present(&folder.join(marker))?,
                "Orbit Sync protects this profile. Use a separate local profile."
            );
        }
    }
    Ok(())
}

// Look through SQLite so committed changes in the write-ahead log are
// visible too. Never create an empty database just to check a new path.
fn require_local_database(path: &Path) -> Result<()> {
    if present(path)? {
        let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        require!(
            !contains_replica_data(&db)?,
            "Orbit Sync data found. Restore a portable export into a separate local profile."
        );
    }
    Ok(())
}

impl Collection {
    pub(crate) fn orbit_require_anki_sync(&self) -> Result<()> {
        require!(
            self.state.orbit_capture.is_none() && !contains_replica_data(&self.storage.db)?,
            "Orbit Sync is active. Use a separate local profile for Anki sync."
        );
        require_local_profile(&self.col_path)?;
        require_local_profile(&self.media_folder)
    }

    pub(crate) fn orbit_check_restore(
        target: &Path,
        media: &Path,
        media_db: &Path,
        incoming: &Path,
    ) -> Result<()> {
        // The RPC accepts independent paths. Check all three before
        // restoring even one attachment. A backup containing a device's
        // private tables must not clone its identity into a new profile.
        for path in [target, media, media_db] {
            require_local_profile(path)?;
        }
        require_local_database(target)?;
        require_local_database(incoming)
    }
}
