//! SQLite can undo a receipt, but it cannot undo deleting a file.
//! Both private staging areas therefore use the same order of operations.
//!
//!   commit receipt + cleanup intent -> unlink regular file -> forget intent
//!                                   ^                       ^
//!                         retry after restart       already missing is OK
//!
//! Each journal defines its own ownership check. An old cleanup intent
//! alone must never override a live job restored from a backup.

use rusqlite::{Connection, Error::InvalidQuery, Result};
use std::{fs, io::ErrorKind, path::Path};

pub(super) struct Retirement {
    pub record: &'static str,
    pub ready: &'static str,
    pub forget: &'static str,
    pub filename: fn(&str) -> Option<String>,
}

impl Retirement {
    pub fn record(&self, db: &Connection, id: &str) -> Result<()> {
        if db.prepare_cached(self.record)?.execute([id])? != 1 {
            return Err(InvalidQuery);
        }
        Ok(())
    }

    pub fn retry(&self, db: &Connection, private: &Path) {
        // Cleanup is best effort. Its failure cannot invalidate an already
        // committed receipt or justify resending the original change.
        if db.is_autocommit() {
            let _ = self.sweep(db, private);
        }
    }

    fn sweep(&self, db: &Connection, private: &Path) -> Result<()> {
        const PAGE: usize = 64;
        let tx = db.unchecked_transaction()?;
        let ids = tx
            .prepare_cached(self.ready)?
            .query_map([PAGE + 1], |row| row.get::<_, String>(0))?
            .collect::<Result<Vec<_>>>()?;
        if ids.is_empty() || !private.symlink_metadata().is_ok_and(|m| m.is_dir()) {
            return Ok(());
        }
        // Move blocked entries to the back only if others are waiting.
        let rotate = ids.len() > PAGE;
        for id in ids.into_iter().take(PAGE) {
            if (self.filename)(&id).is_some_and(|name| remove(&private.join(name))) {
                tx.prepare_cached(self.forget)?.execute([&id])?;
            } else if rotate {
                self.record(&tx, &id)?;
            }
        }
        tx.commit()
    }
}

fn remove(path: &Path) -> bool {
    match path.symlink_metadata() {
        Ok(meta) => meta.is_file() && fs::remove_file(path).is_ok(),
        Err(error) => error.kind() == ErrorKind::NotFound,
    }
}
