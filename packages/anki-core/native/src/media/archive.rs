//! A file present at enrollment can be missing from the private archive.
//! Its manifest proves what the user had, but a digest cannot play audio.
//! Keep a copy before either the user or a remote install removes it.
//!
//!   working file -> private temporary copy -> verify -> publish by digest
//!                                                           |
//!                              safe to trash or replace <----+
//!
//! The ordered deletion later records the digest in field history. A
//! failed deletion leaves a reusable copy, never a fictitious history row.

use super::{capture, crypto, state::Store, valid_name, Result};
use rusqlite::OptionalExtension;
use std::{
    fs,
    path::{Path, PathBuf},
};

pub(crate) fn before_trash(media: PathBuf, key: &str, names: &[String]) -> Result<()> {
    let store = Store::open(media, key)?;
    let mut lookup = store
        .db
        .prepare("SELECT local FROM files WHERE name=?1 AND local!=''")?;
    for name in names {
        if !valid_name(name) {
            return Err("Invalid attachment name.".into());
        }
        // A never-synced file has no earlier version to recover from the
        // journal. It still gets the ordinary local trash and restore path.
        let local: Option<String> = lookup.query_row([name], |row| row.get(0)).optional()?;
        if let Some(digest) = local {
            retain(&store, name, &digest)?;
        }
    }
    Ok(())
}

pub(super) fn retain(store: &Store, name: &str, digest: &str) -> Result<()> {
    if !crypto::valid_digest(digest) {
        return Err("Invalid attachment digest.".into());
    }
    let target = store.private.join(digest);
    // Most files arrived through the log and already have an object.
    // Verify it before giving up the last known working copy.
    if capture::inspect(&target)?.0 == digest {
        return Ok(());
    }
    let stage = store
        .private
        .join(format!("retain-{}.tmp", hex::encode(crypto::random()?)));
    copy_verified(&store.media.join(name), &stage, digest)?;
    if let Err(error) = fs::rename(&stage, target) {
        let _ = fs::remove_file(stage);
        return Err(error.into());
    }
    Ok(())
}

// The working path and any exported copy must be independent of the
// archive. A hard link would let a later in-place edit rewrite history.
pub(super) fn copy_verified(source: &Path, target: &Path, digest: &str) -> Result<()> {
    use std::fs::{self, File, OpenOptions};
    use std::io::{self, Seek};

    if !source.symlink_metadata()?.is_file() {
        return Err("Missing attachment copy.".into());
    }
    let mut input = File::open(source)?;
    let mut options = OpenOptions::new();
    options.create_new(true).read(true).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut output = options.open(target)?;
    // Verify the actual exported bytes, including edits that raced the
    // copy. Both passes use bounded buffers even for a long recording.
    let result = (|| {
        io::copy(&mut input, &mut output)?;
        output.rewind()?;
        if super::capture::hash(&mut output)? != digest {
            return Err("Damaged attachment copy.".into());
        }
        output.sync_all()?;
        Ok(())
    })();
    if result.is_err() {
        drop(output);
        let _ = fs::remove_file(target);
    }
    result
}
