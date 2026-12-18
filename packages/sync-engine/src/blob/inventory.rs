//! A bucket can hold unrelated objects and an encrypted manifest cannot
//! tell the host which chunks belong to a backup. Remember the digests
//! locally once a publisher has uploaded the entire set.
//!
//! ```text
//! verified uploads -> inventory -> subtract verified local files
//!                                   |
//!                                   +--> fetch missing IDs only
//! ```
//!
//! The checksum detects accidental truncation, including a cut exactly
//! between IDs. Like the local files themselves, it requires a trusted host.

use std::{
    collections::BTreeSet,
    fs,
    io::{self, Write},
    path::Path,
};

/// Only a missing file means the host has no publication history. An
/// unreadable or damaged inventory must never look like an empty one.
pub(super) fn read(root: &Path, name: &str) -> io::Result<Option<BTreeSet<String>>> {
    let path = root.join(name);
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

/// Two publishers can both pass the inventory check before either writes.
/// Lock a stable sibling because saving replaces the inventory by rename.
/// Leave the empty file in place so all processes lock the same file even
/// across retries. The OS releases the lock when the handle closes.
pub(super) fn lock(root: &Path, name: &str) -> io::Result<fs::File> {
    let file = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(root.join(format!("{name}.lock")))?;
    file.try_lock()?;
    Ok(file)
}

/// A missing local file on a later run is not permission to forget an old chunk.
pub(super) fn check(root: &Path, name: &str, ids: &BTreeSet<String>) -> io::Result<()> {
    if !ids.iter().all(|id| super::valid_id(id))
        || read(root, name)?.is_some_and(|old| !old.is_subset(ids))
    {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    Ok(())
}

pub(super) fn save(root: &Path, name: &str, ids: &BTreeSet<String>) -> io::Result<()> {
    check(root, name, ids)?;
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
    temp.persist(root.join(name))?;
    #[cfg(unix)]
    fs::File::open(root)?.sync_all()?;
    Ok(())
}

#[test]
fn publication_preserves_old_ids_and_rejects_incomplete_inventories() {
    use super::digest;
    let name = "blob-inventory.sha256";
    let read = |root: &Path| self::read(root, name);
    let save = |root: &Path, ids: &BTreeSet<String>| self::save(root, name, ids);
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    assert_eq!(read(root).unwrap(), None);
    assert!(save(root, &["../bad".to_owned()].into()).is_err());
    let mut ids = std::collections::BTreeSet::from([digest(b"one")]);
    save(root, &ids).unwrap();
    ids.insert(digest(b"two"));
    save(root, &ids).unwrap();
    assert!(save(root, &Default::default()).is_err());
    assert_eq!(read(root).unwrap(), Some(ids));
    let path = root.join("blob-inventory.sha256");
    for content in [
        "truncated",
        "bad checksum\n",
        &format!("{}\n../bad", digest(b"../bad")),
    ] {
        fs::write(&path, content).unwrap();
        assert!(read(root).is_err());
    }
    fs::remove_file(&path).unwrap();
    fs::create_dir(path).unwrap();
    assert!(read(root).is_err());
}
