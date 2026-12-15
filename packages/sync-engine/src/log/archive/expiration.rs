//! Expiration is a private restore operation. The host must authenticate
//! explicit permission to expire a particular snapshot before calling it.
//! A normal archival receipt alone never authorizes deleting history.
//!
//!   cursor       1 ........ N     N+1 ........ M      M+1 .... head
//!   storage       retry hashes    archived packets    SQLite payloads
//!   resume at     < N: stop       >= N: ordinary replay
//!
//! Keep the ordered IDs, decisions, authority tables and logical fragment
//! IDs. An old upload can still arrive after a device rebuilds from N.
//! A digest lets the relay reject a changed retry without keeping its body.

use super::{load, Log, HEADER};
use crate::fragments;
use rusqlite::{params, Connection, Error::InvalidQuery, Result};
use sha2::{Digest, Sha256};
use std::path::Path;

pub(in crate::log) fn floor(db: &Connection) -> Result<i64> {
    if !db.table_exists(None, "expired_packets")? {
        return Ok(0);
    }
    db.query_row("SELECT max(cursor) FROM expired_packets", [], |r| r.get(0))
}

// Read one verified block at a time. Only the fixed marker and logical
// operation ID are needed to reconstruct a final fragment's checkpoint.
fn remember(db: &Connection, root: &Path) -> Result<()> {
    let mut select =
        db.prepare("SELECT cursor,block,start,size FROM archive_index ORDER BY cursor")?;
    let mut rows = select.query([])?;
    let mut insert = db.prepare("INSERT INTO expired_packets VALUES(?1,?2,?3)")?;
    let mut block = String::new();
    let mut bytes = Vec::new();
    while let Some(row) = rows.next()? {
        let id: String = row.get(1)?;
        if id != block {
            bytes = load(root, &id)?;
            block = id;
        }
        let start: usize = row.get(2)?;
        let size: usize = row.get(3)?;
        let body = bytes
            .get(start..start.checked_add(size).ok_or(InvalidQuery)?)
            .ok_or(InvalidQuery)?;
        if start < HEADER.len() || body.len() < 16 {
            return Err(InvalidQuery);
        }
        let prefix = hex::encode(&body[..body.len().min(fragments::ID / 2)]);
        let logical = if prefix.starts_with(fragments::MAGIC) {
            prefix.as_str()
        } else {
            ""
        };
        let cursor: i64 = row.get(0)?;
        let digest = Sha256::digest(body);
        insert.execute(params![cursor, digest.as_slice(), logical])?;
    }
    Ok(())
}

impl Log {
    /// Work only on a new, unpublished restore. Discard that directory on
    /// any failure. A successful backup remains the operator's rollback.
    pub fn expire_prefix(
        copy: &mut Connection,
        root: &Path,
        through: i64,
        digest: &str,
        manifest: &str,
        required: &[&str],
    ) -> Result<()> {
        // Require the latest archived boundary or a newer one. This makes
        // each removed block wholly owned by the expired prefix. An owner
        // can archive first, verify the snapshot, then expire on a later restore.
        let latest = "SELECT EXISTS(SELECT 1 FROM archive_snapshots
            WHERE cursor=(SELECT max(cursor) FROM archive_snapshots) AND cursor=?1 AND manifest=?2)";
        let matches = |r: &rusqlite::Row| r.get::<_, bool>(0);
        if copy.table_exists(None, "archive_snapshots")?
            && copy.query_row(latest, params![through, manifest], matches)?
        {
            if through <= floor(copy)?
                || hex::encode(crate::log::checkpoint::at(copy, through)?) != digest
            {
                return Err(InvalidQuery);
            }
            Self::check_archive_inventory(copy, root)?;
        } else {
            Self::archive_prefix(copy, root, through, digest, manifest, required)?;
        }
        let tx = copy.transaction()?;
        tx.execute_batch(
            "CREATE TABLE IF NOT EXISTS expired_packets(
            cursor INTEGER PRIMARY KEY, digest BLOB NOT NULL CHECK(length(digest)=32),
            prefix TEXT NOT NULL) STRICT;
            CREATE TEMP TABLE retired_blocks AS SELECT DISTINCT block FROM archive_index
            EXCEPT SELECT id FROM archive_required EXCEPT SELECT manifest FROM archive_snapshots;",
        )?;
        remember(&tx, root)?;
        tx.execute("DELETE FROM archive_index", [])?;
        Self::check_archive_inventory(&tx, root)?;
        tx.commit()?;
        {
            let mut select = copy.prepare("SELECT block FROM temp.retired_blocks")?;
            let mut rows = select.query([])?;
            while let Some(row) = rows.next()? {
                // Every name passed load() before the commit. No caller
                // paths or unverified names can reach this removal.
                std::fs::remove_file(root.join(row.get::<_, String>(0)?))
                    .map_err(super::writer::storage)?;
            }
        }
        copy.execute_batch("DROP TABLE temp.retired_blocks; VACUUM")
    }
}
