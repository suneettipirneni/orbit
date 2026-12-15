//! A retention floor ends the *hot* part of a cursor's lifetime. It must
//! never end a device's ability to finish a pending upload.
//!
//! ```text
//!     SQLite                immutable ciphertext objects
//!     1  id  decision  ---> block A [packet 1 | packet 2]
//!     2  id  decision  --------^
//!     --------------------- confirmed snapshot at 2
//!     3  id  decision  payload
//! ```
//!
//! A newly paired device can start at 2. A returning device at 1 can have
//! a provisional edit based on 1, so it must see the exact decision at 2.
//! Read the old bytes only for such pulls and exact retries. No snapshot
//! ever replaces the queued work on a returning device.

mod expiration;
pub(super) use expiration::floor;
mod inventory;
mod writer;
use super::Log;
use rusqlite::{functions::FunctionFlags, Connection, Error, Result};
use sha2::{Digest, Sha256};
use std::{fs::File, io::Read, path::Path};

const LIMIT: usize = 8 * 1024 * 1024;
// Domain separation also ensures the smallest block is larger than the
// minimum sealed object size. There are no filenames or secrets inside.
const HEADER: &[u8] = b"Sync/archive/v1\0";

fn load(root: &Path, id: &str) -> Result<Vec<u8>> {
    if id.len() != 64 || !crate::protocol::valid_hex(id) {
        return Err(Error::InvalidQuery);
    }
    let path = root.join(id);
    let io = |e| Error::UserFunctionError(Box::new(e));
    if !path.symlink_metadata().map_err(io)?.is_file() {
        return Err(Error::InvalidQuery);
    }
    let mut bytes = Vec::new();
    File::open(path)
        .map_err(io)?
        .take((LIMIT + 1) as u64)
        .read_to_end(&mut bytes)
        .map_err(io)?;
    if bytes.len() > LIMIT
        || !bytes.starts_with(HEADER)
        || hex::encode(Sha256::digest(&bytes)) != id
    {
        return Err(Error::InvalidQuery);
    }
    Ok(bytes)
}

impl Log {
    /// Register on the owning connection before opening a log or repacking
    /// a backup. The directory is host configuration, never data from SQL.
    /// Cache one verified block so a 256-row page does not reread it 256 times.
    pub fn attach_archive(db: &Connection, root: &Path) -> Result<()> {
        if !db.table_exists(None, "archive_index")? {
            return Ok(());
        }
        let root = root.to_owned();
        let cache = std::sync::Mutex::new((String::new(), Vec::new()));
        db.create_scalar_function("sync_packet", 3, FunctionFlags::SQLITE_UTF8, move |ctx| {
            let id: String = ctx.get(0)?;
            let start: usize = ctx.get(1)?;
            let size: usize = ctx.get(2)?;
            let mut cache = cache.lock().map_err(|_| Error::InvalidQuery)?;
            if id != cache.0 {
                *cache = (id.clone(), load(&root, &id)?);
            }
            let end = start.checked_add(size).ok_or(Error::InvalidQuery)?;
            if start < HEADER.len() || size < 16 {
                return Err(Error::InvalidQuery);
            }
            Ok(hex::encode(
                cache.1.get(start..end).ok_or(Error::InvalidQuery)?,
            ))
        })?;
        // A TEMP view keeps the file reader out of the persisted schema.
        // The size column avoids opening a cold block for a compact echo.
        db.execute_batch("CREATE TEMP VIEW restored_changes AS
            SELECT c.cursor,c.id,
            CASE WHEN a.cursor IS NULL THEN c.body ELSE sync_packet(a.block,a.start,a.size) END AS body,
            2*coalesce(a.size,octet_length(c.payload)) AS wire_size
            FROM main.changes c LEFT JOIN main.archive_index a ON c.cursor=a.cursor;")
    }
}
