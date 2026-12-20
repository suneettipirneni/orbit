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
    fs::File,
    io::{self, Seek},
    path::{Path, PathBuf},
};

use tempfile::NamedTempFile;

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

// A crash between rename and SQLite commit leaves an intact object
// but no .part file. Both the repair planner and the final packet must
// agree on when this is enough to skip replaying the missing prefix.
//
//   owned regular file + matching digest -> finish the interrupted commit
//   absent, linked or damaged object     -> rebuild from trusted bytes
//
// Opening a symlink would verify someone else's file. A hard link can
// pass the same checksum today and change with a later edit elsewhere.
pub(super) fn reusable(store: &Store, digest: &str) -> Result<bool> {
    if !crypto::valid_digest(digest) {
        return Err("Invalid attachment digest.".into());
    }
    let path = store.private.join(digest);
    let metadata = match path.symlink_metadata() {
        Ok(meta) => meta,
        Err(err) if err.kind() == io::ErrorKind::NotFound => return Ok(false),
        Err(err) => return Err(err.into()),
    };
    if !metadata.is_file() {
        return Ok(false);
    }
    #[cfg(unix)]
    if std::os::unix::fs::MetadataExt::nlink(&metadata) > 1 {
        return Ok(false);
    }
    Ok(capture::inspect(&path)?.0 == digest)
}

pub(super) fn retain(store: &Store, name: &str, digest: &str) -> Result<()> {
    if reusable(store, digest)? {
        return Ok(());
    }
    let target = store.private.join(digest);
    verified_stage(&store.media.join(name), &store.private, digest)?.persist(target)?;
    Ok(())
}

// Each publication gets a fresh file. Reusing even a private scratch
// pathname is unsafe after an interrupted hard-link publication:
//
//     publish.tmp ---+
//                    +--> same bytes on disk
//     answer.mp3 ----+
//
// Opening the old scratch name for writing would truncate the answer.
// A newly created inode also keeps a later edit to the working file
// independent of the archived version. The caller chooses the directory
// so publishing the result never requires a cross-volume rename.
pub(super) fn verified_stage(source: &Path, folder: &Path, digest: &str) -> Result<NamedTempFile> {
    if !source.symlink_metadata()?.is_file() {
        return Err("Missing attachment copy.".into());
    }
    let mut input = File::open(source)?;
    let mut stage = NamedTempFile::new_in(folder)?;
    let output = stage.as_file_mut();
    // Verify the actual copied bytes, including edits racing the copy.
    // Both passes use bounded buffers even for a long recording. Dropping
    // the stage removes the partial copy on every error path.
    io::copy(&mut input, output)?;
    output.rewind()?;
    if capture::hash(output)? != digest {
        return Err("Damaged attachment copy.".into());
    }
    output.sync_all()?;
    Ok(stage)
}
