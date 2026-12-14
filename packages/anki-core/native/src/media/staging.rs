//! Initial imports and live downloads use the same crash boundary.
//! A private staging file can be ahead of SQLite by an uncommitted
//! suffix. It must never be padded with zeroes to hide a missing prefix.

use super::Result;
use std::{
    fs::OpenOptions,
    io::{ErrorKind, Seek, SeekFrom, Write},
    path::Path,
};

pub fn length(path: &Path) -> Result<u64> {
    match path.symlink_metadata() {
        Ok(meta) if meta.is_file() => Ok(meta.len()),
        Ok(_) => Err("Invalid media staging file.".into()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(0),
        Err(e) => Err(e.into()),
    }
}

pub fn append(path: &Path, offset: u64, bytes: &[u8]) -> Result<()> {
    if length(path)? < offset {
        return Err("Missing partial media file.".into());
    }
    let mut file = OpenOptions::new()
        .write(true)
        .create(offset == 0)
        .truncate(false)
        .open(path)?;
    if file.metadata()?.len() < offset {
        return Err("Missing partial media file.".into());
    }
    file.set_len(offset)?;
    file.seek(SeekFrom::Start(offset))?;
    file.write_all(bytes)?;
    file.sync_all()?;
    Ok(())
}
