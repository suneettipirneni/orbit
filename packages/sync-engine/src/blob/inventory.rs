//! A bucket can hold unrelated objects and an encrypted manifest cannot
//! tell the host which chunks belong to a backup. Remember the digests
//! locally once a publisher has uploaded the entire set.
//!
//!     verified uploads -> inventory -> subtract verified local files
//!                                       |
//!                                       +--> fetch missing IDs only
//!
//! The checksum detects accidental truncation, including a cut exactly
//! between IDs. Like the local files themselves, it requires a trusted host.

use std::{
    collections::BTreeSet,
    fs,
    io::{self, Write},
    path::Path,
};

const FILE: &str = "blob-inventory.sha256";

/// Only a missing file means the host has no publication history. An
/// unreadable or damaged inventory must never look like an empty one.
pub fn read(root: &Path) -> io::Result<Option<BTreeSet<String>>> {
    let path = root.join(FILE);
    let info = match path.symlink_metadata() {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        other => other?,
    };
    if !info.is_file() {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let text = fs::read_to_string(path)?;
    let (checksum, list) = text.split_once('\n').ok_or(io::ErrorKind::InvalidData)?;
    if super::digest(list.as_bytes()) != checksum || !list.lines().all(super::valid_id) {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(Some(list.lines().map(str::to_owned).collect()))
}

/// Call from a single publisher after all writes succeed. A missing
/// local file on a later run is not permission to forget an old chunk.
pub fn save(root: &Path, ids: &BTreeSet<String>) -> io::Result<()> {
    if !ids.iter().all(|id| super::valid_id(id))
        || read(root)?.is_some_and(|old| !old.is_subset(ids))
    {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    let mut list = String::new();
    for id in ids {
        list.push_str(id);
        list.push('\n');
    }
    // Rename within the same filesystem so a concurrent backup reads
    // either complete generation, even if the publisher stops mid-write.
    let mut temp = tempfile::NamedTempFile::new_in(root)?;
    writeln!(temp, "{}", super::digest(list.as_bytes()))?;
    temp.write_all(list.as_bytes())?;
    temp.as_file().sync_all()?;
    temp.persist(root.join(FILE))?;
    #[cfg(unix)]
    fs::File::open(root)?.sync_all()?;
    Ok(())
}
