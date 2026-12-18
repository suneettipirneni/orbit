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
        .read(true)
        .write(true)
        .create(offset == 0)
        .truncate(false)
        .open(path)?;
    let metadata = file.metadata()?;
    if metadata.len() < offset {
        return Err("Missing partial media file.".into());
    }
    // Restoring a backup can deduplicate identical files by hard link.
    // In that case set_len or write would also edit the saved recording.
    //
    //     song.part ---+                             song.part -> prefix + chunk
    //                  +-> prefix  -- fresh copy -->
    //     saved.mp3 ---+                             saved.mp3 -> prefix
    //
    // Copy only the committed prefix. A failed copy leaves both paths
    // intact. Ordinary downloads still append in place in constant space.
    #[cfg(unix)]
    {
        use std::{
            io::{self, Read},
            os::unix::fs::MetadataExt,
        };
        if metadata.nlink() > 1 {
            let mut fresh = tempfile::NamedTempFile::new_in(
                path.parent().ok_or("Missing staging directory.")?,
            )?;
            if io::copy(&mut file.take(offset), &mut fresh)? != offset {
                return Err("Missing partial media file.".into());
            }
            fresh.write_all(bytes)?;
            fresh.as_file().sync_all()?;
            fresh.persist(path)?;
            return Ok(());
        }
    }
    file.set_len(offset)?;
    file.seek(SeekFrom::Start(offset))?;
    file.write_all(bytes)?;
    file.sync_all()?;
    Ok(())
}
