//! The backup contains a fixed set of database files and a flat folder
//! of encrypted seed objects. Never recurse through a live data folder.
//! An operator could have put a private owner file next to the relay.
//!
//! All writes go into a brand new private directory. A failed command
//! leaves it available for inspection. No cleanup step can remove an
//! existing backup, overwrite a live collection, or follow a link.

use super::Result;
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::{self, Write},
    path::Path,
};
use sync_engine::blob;

#[cfg(unix)]
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};

fn mkdir(path: &Path) -> Result<()> {
    let mut builder = fs::DirBuilder::new();
    #[cfg(unix)]
    builder.mode(0o700);
    builder.create(path)?;
    Ok(())
}

pub(super) fn new_file(path: &Path) -> Result<File> {
    let mut options = File::options();
    options.create_new(true).write(true);
    #[cfg(unix)]
    options.mode(0o600);
    Ok(options.open(path)?)
}

pub(super) fn sync(path: &Path) -> Result<()> {
    File::open(path)?.sync_all()?;
    Ok(())
}

pub(super) fn sync_directory(path: &Path) -> Result<()> {
    #[cfg(unix)]
    sync(path)?;
    Ok(())
}

pub(super) fn outside<'a>(from: &Path, to: &'a Path) -> Result<&'a Path> {
    let parent = to.parent().ok_or("Expected a new directory.")?;
    let parent = if parent.as_os_str().is_empty() {
        Path::new(".")
    } else {
        parent
    };
    if parent.canonicalize()?.starts_with(from.canonicalize()?) {
        return Err("Place the new directory outside the source.".into());
    }
    Ok(parent)
}

pub(super) fn prepare(from: &Path, to: &Path) -> Result<()> {
    let parent = outside(from, to)?;
    mkdir(to)?;
    sync_directory(parent)?;
    mkdir(&to.join("objects"))
}

pub(super) fn regular(path: &Path) -> Result<File> {
    if !path.symlink_metadata()?.is_file() {
        return Err("Expected a regular backup file.".into());
    }
    Ok(File::open(path)?)
}

// Stream the entire SQLite file through a fixed-size buffer. A large
// collection should not require a second copy in memory to verify it.
pub(super) fn database_digest(path: &Path, destination: Option<&Path>) -> Result<[u8; 32]> {
    let mut file = regular(path)?;
    if let Some(to) = destination {
        let mut output = new_file(to)?;
        io::copy(&mut file, &mut output)?;
        output.sync_all()?;
        drop(output);
        file = regular(to)?;
    }
    let mut digest = Sha256::new();
    io::copy(&mut file, &mut digest)?;
    Ok(digest.finalize().into())
}

// A seed object's name is the SHA-256 of its encrypted bytes. Check
// every name against its contents, even on the initial backup. A list
// of names alone would miss a damaged byte in an otherwise intact file.
pub(super) fn objects(source: &Path, destination: Option<&Path>) -> Result<Vec<String>> {
    if !source.symlink_metadata()?.is_dir() {
        return Err("Expected a real seed directory.".into());
    }
    let mut names = Vec::new();
    for entry in fs::read_dir(source)? {
        let id = entry?
            .file_name()
            .into_string()
            .map_err(|_| "Invalid object ID.")?;
        if !blob::valid_id(&id) {
            return Err("Unexpected file in seed directory.".into());
        }
        let bytes = crate::snapshot::verified(source, &id)?;
        if let Some(folder) = destination {
            write_object(folder, &id, &bytes)?;
        }
        names.push(id);
    }
    if let Some(folder) = destination {
        sync_directory(folder)?;
    }
    names.sort_unstable();
    Ok(names)
}

fn write_object(folder: &Path, id: &str, bytes: &[u8]) -> Result<()> {
    let mut file = new_file(&folder.join(id))?;
    file.write_all(bytes)?;
    file.sync_all()?;
    Ok(())
}

// The bucket may be offline during a backup. Prefer the host's verified
// copy, including any new seed files that have yet to be published.
// Only recover absent files. Corrupt local bytes still warrant attention.
pub(super) async fn copy_objects(source: &Path, destination: &Path) -> Result<()> {
    use crate::snapshot::Objects;

    let published = blob::inventory::read(source)?;
    if published.is_none() && std::env::var_os("ORBIT_BLOB_URL").is_some() {
        return Err("Missing blob inventory. Run --publish-blobs with the complete local seed before backup.".into());
    }
    let folder = source.join("objects");
    let local = match folder.symlink_metadata() {
        Ok(_) => objects(&folder, Some(destination))?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Vec::new(),
        Err(e) => return Err(e.into()),
    };
    let mut missing = published.unwrap_or_default();
    for id in local {
        missing.remove(&id);
    }
    if missing.is_empty() {
        return Ok(());
    }
    let Objects::Cloud(store) = Objects::open(source)? else {
        return Err("Set ORBIT_BLOB_URL to recover missing published blobs.".into());
    };
    for id in missing {
        // get verifies the digest. Write directly into the unsealed
        // archive so a failed backup never modifies the live relay.
        let bytes = store
            .get(&id)
            .await
            .map_err(|_| "Could not recover a published blob.")?;
        write_object(destination, &id, &bytes)?;
    }
    sync_directory(destination)
}
