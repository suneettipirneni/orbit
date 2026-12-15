//! Only a private restore can advance the floor. File publication precedes
//! removal of each hot body. A failed restore cannot affect the source
//! backup and its directory never receives the live access registry.

use super::{load, Log, HEADER, LIMIT};
use crate::log::checkpoint;
use rusqlite::{params, Connection, Error::InvalidQuery, Result, TransactionBehavior};
use sha2::{Digest, Sha256};
use std::{fs::File, io::Write, path::Path};

pub(super) fn storage(error: std::io::Error) -> rusqlite::Error {
    rusqlite::Error::UserFunctionError(Box::new(error))
}

fn save(root: &Path, block: &[u8]) -> Result<String> {
    let id = hex::encode(Sha256::digest(block));
    let mut options = File::options();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    match options.open(root.join(&id)) {
        Ok(mut file) => {
            file.write_all(block).map_err(storage)?;
            file.sync_all().map_err(storage)?;
        }
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
        Err(e) => return Err(storage(e)),
    }
    // Re-read through the same digest check used by returning devices.
    load(root, &id)?;
    Ok(id)
}

impl Log {
    /// The caller authenticates the snapshot statement. The engine checks
    /// its position against the actual packed collection under the writer
    /// lock. A media cursor belongs to a different stream.
    pub fn archive_prefix(
        copy: &mut Connection,
        root: &Path,
        through: i64,
        digest: &str,
        manifest: &str,
        required: &[&str],
    ) -> Result<()> {
        let tx = copy.transaction_with_behavior(TransactionBehavior::Immediate)?;
        if !tx.table_exists(None, "collection_format")?
            || !super::inventory::present(root, manifest)
            || through <= 0
            || through > Self::backup_position(&tx)?
            || hex::encode(checkpoint::at(&tx, through)?) != digest
        {
            return Err(InvalidQuery);
        }
        tx.execute_batch("CREATE TABLE IF NOT EXISTS archive_index(
            cursor INTEGER PRIMARY KEY,block TEXT NOT NULL,start INTEGER NOT NULL,size INTEGER NOT NULL
            ) STRICT;
            CREATE TABLE IF NOT EXISTS archive_required(id TEXT PRIMARY KEY) STRICT;
            CREATE TABLE IF NOT EXISTS archive_snapshots(
            cursor INTEGER PRIMARY KEY,manifest TEXT NOT NULL) STRICT;")?;
        let mut cursor: i64 = tx.query_row(
            "SELECT coalesce(max(cursor),0) FROM archive_snapshots",
            [],
            |r| r.get(0),
        )?;
        if through <= cursor {
            return Err(InvalidQuery);
        }
        {
            let mut remember =
                tx.prepare_cached("INSERT OR IGNORE INTO archive_required(id) VALUES(?1)")?;
            for id in required {
                if !super::inventory::present(root, id) {
                    return Err(InvalidQuery);
                }
                remember.execute([id])?;
            }
        }
        while cursor < through {
            let mut bytes = HEADER.to_vec();
            let mut entries = Vec::new();
            {
                let mut stmt = tx.prepare_cached(
                    "SELECT cursor,payload FROM changes
                     WHERE cursor>?1 AND cursor<=?2 ORDER BY cursor",
                )?;
                let mut rows = stmt.query(params![cursor, through])?;
                while let Some(row) = rows.next()? {
                    let payload = row.get_ref(1)?.as_blob().map_err(|_| InvalidQuery)?;
                    if bytes.len() + payload.len() > LIMIT
                        || (!entries.is_empty() && bytes.len() + payload.len() > 1024 * 1024)
                    {
                        break;
                    }
                    cursor += 1;
                    if row.get::<_, i64>(0)? != cursor || payload.len() < 16 {
                        return Err(InvalidQuery);
                    }
                    entries.push((cursor, bytes.len(), payload.len()));
                    bytes.extend_from_slice(payload);
                }
            }
            if entries.is_empty() {
                return Err(InvalidQuery);
            }
            let id = save(root, &bytes)?;
            let mut insert = tx.prepare_cached("INSERT INTO archive_index VALUES(?1,?2,?3,?4)")?;
            for (pos, start, size) in entries {
                insert.execute(params![pos, id, start, size])?;
            }
        }
        #[cfg(unix)]
        File::open(root)
            .and_then(|dir| dir.sync_all())
            .map_err(storage)?;
        // Empty payloads cannot be valid packets. Keep IDs in place so
        // fragment reservations and the next rowid survive compaction.
        tx.execute(
            "UPDATE changes SET payload=x'' WHERE cursor<=?1 AND length(payload)>0",
            [through],
        )?;
        tx.execute(
            "INSERT INTO archive_snapshots VALUES(?1,?2)",
            params![through, manifest],
        )?;
        Log::check_archive_inventory(&tx, root)?;
        tx.commit()?;
        copy.execute_batch("VACUUM")
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn failed_publication_and_repeated_blocks() {
        let root = std::env::temp_dir().join(format!("archive-save-{}", std::process::id()));
        let block = [HEADER, b"encrypted packet"].concat();
        assert!(save(&root, &block).is_err());
        std::fs::create_dir(&root).unwrap();
        let id = save(&root, &block).unwrap();
        assert_eq!(save(&root, &block).unwrap(), id);
        std::fs::write(root.join(id), b"incomplete").unwrap();
        assert!(save(&root, &block).is_err());
        std::fs::remove_dir_all(root).unwrap();
    }
}
