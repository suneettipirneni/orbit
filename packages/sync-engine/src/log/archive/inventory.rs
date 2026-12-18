//! Listing a directory only proves which files remain. A backup must
//! independently prove which files *should* be there. Check the immutable
//! index on the frozen copy, outside the live writer's critical section.
//! The host checks the file contents against their names during copying.

use super::Log;
use crate::protocol::valid_hex;
use rusqlite::{Connection, Error::InvalidQuery, Result};
use std::path::Path;

pub(super) fn present(root: &Path, id: &str) -> bool {
    id.len() == 64 && valid_hex(id) && root.join(id).symlink_metadata().is_ok_and(|m| m.is_file())
}

impl Log {
    pub fn check_archive_inventory(db: &Connection, root: &Path) -> Result<()> {
        if !db.table_exists(None, "archive_index")? {
            return Ok(());
        }
        let floor: i64 = db.query_row("SELECT max(cursor) FROM archive_snapshots", [], |r| {
            r.get(0)
        })?;
        let expired = super::floor(db)?;
        if expired > 0 {
            let contiguous = "SELECT count(*)=?1 AND min(e.cursor)=1 AND max(e.cursor)=?1
                 FROM expired_packets e JOIN changes c USING(cursor) WHERE length(c.payload)=0";
            let valid: bool = db.query_row(contiguous, [expired], |r| r.get(0))?;
            if !valid || expired > floor {
                return Err(InvalidQuery);
            }
        }
        // A unique positive index with N rows ending at N has no holes.
        // Every hot row in that range must still retain its original ID.
        let valid: bool = db.query_row(
            "SELECT count(*)=?1-?2 AND (count(*)=0 OR (min(a.cursor)=?2+1 AND max(a.cursor)=?1))
             FROM archive_index a JOIN changes c USING(cursor) WHERE length(c.payload)=0",
            [floor, expired],
            |r| r.get(0),
        )?;
        if !valid || floor <= 0 {
            return Err(InvalidQuery);
        }
        let mut ids = db.prepare(
            "SELECT block FROM archive_index UNION SELECT id FROM archive_required
            UNION SELECT manifest FROM archive_snapshots",
        )?;
        let mut rows = ids.query([])?;
        while let Some(row) = rows.next()? {
            if !present(root, &row.get::<_, String>(0)?) {
                return Err(InvalidQuery);
            }
        }
        Ok(())
    }
}
