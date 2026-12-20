//! Two devices can import unrelated decks while offline. Neither sees a
//! local collision, so Anki's normal "rename only if taken" check would
//! let both notes refer to chart.png even after only one image survives.
//!
//!    archive filename -> digest of decoded bytes -> destination filename
//!            |                                           |
//!            +------------- Anki MediaUseMap ------------+
//!                             |              |
//!                       rewrite fields    copy used files
//!
//! Decide before note import so the transaction and the outgoing change
//! both contain the final reference. Anki still parses the markup, tracks
//! which files are used and maintains its own SHA-1 media database.

use super::*;
use crate::media::files::{normalize_filename, split_and_truncate_filename};
use sha2::{Digest, Sha256};
use std::io::{self, Read};
use std::path::Path;

pub(super) fn remap(
    entry: &mut SafeMediaEntry,
    archive: &mut ZipArchive<File>,
    folder: &Path,
    compressed: bool,
) -> Result<String> {
    let digest = entry_digest(entry, archive, compressed)?;
    assign_name(entry, folder, &digest)
}

pub(super) fn entry_digest(
    entry: &SafeMediaEntry,
    archive: &mut ZipArchive<File>,
    compressed: bool,
) -> Result<String> {
    // Older packages contain raw files. Modern ones wrap each file in
    // zstd. Hash the same bytes the editor saves, with bounded memory,
    // independent of the archive format or its advertised checksum.
    let file = entry.fetch_file(archive)?;
    let digest = if compressed {
        zstd::stream::read::Decoder::new(file).and_then(hash)
    } else {
        hash(file)
    }
    .context(FileIoSnafu {
        path: &entry.name,
        op: FileOp::Read,
    })?;
    Ok(digest)
}

// Stylesheets use their final rewritten bytes. All other media is hashed
// directly from the archive. Both must respect an existing local file.
pub(super) fn assign_name(
    entry: &mut SafeMediaEntry,
    folder: &Path,
    digest: &str,
) -> Result<String> {
    let name = content_name(&entry.name, digest);
    install_as(entry, folder, digest, name)
}

pub(super) fn install_as(
    entry: &mut SafeMediaEntry,
    folder: &Path,
    digest: &str,
    name: String,
) -> Result<String> {
    let path = folder.join(&name);
    // A manual replacement can leave unrelated bytes under a generated
    // name. Never overwrite those bytes just because the suffix matches.
    match path.symlink_metadata() {
        Ok(meta) if !meta.is_file() => invalid_input!("Media destination is not a regular file"),
        Ok(_) => {
            let actual = File::open(&path).and_then(hash).context(FileIoSnafu {
                path: &path,
                op: FileOp::Read,
            })?;
            if actual != digest {
                invalid_input!("Existing media does not match its content name");
            }
        }
        Err(err) if err.kind() == io::ErrorKind::NotFound => {}
        Err(err) => Err(err).context(FileIoSnafu {
            path: &path,
            op: FileOp::Read,
        })?,
    }
    Ok(mem::replace(&mut entry.name, name))
}

fn hash(mut reader: impl Read) -> io::Result<String> {
    let mut digest = Sha256::new();
    let mut buffer = [0; 64 * 1024];
    loop {
        match reader.read(&mut buffer) {
            Ok(0) => return Ok(hex::encode(digest.finalize())),
            Ok(n) => digest.update(&buffer[..n]),
            Err(err) if err.kind() == io::ErrorKind::Interrupted => continue,
            Err(err) => return Err(err),
        }
    }
}

// Keep this in step with contentMediaFilename in anki-renderer. Reserve
// space for the suffix before Anki shortens a long UTF-8 stem. Exporting
// and importing a previously named file must not grow another suffix.
fn content_name(original: &str, digest: &str) -> String {
    let lower = original.to_lowercase();
    let normalized = normalize_filename(&lower);
    let name = normalized.trim_start_matches('.');
    let suffix = format!("-{}", &digest[..32]);
    let stem = name.rsplit_once('.').map_or(name, |(stem, _)| stem);
    if stem.ends_with(&suffix) {
        return name.to_owned();
    }
    let (stem, ext) = split_and_truncate_filename(name, 120 - suffix.len());
    let stem = if stem.is_empty() { "file" } else { stem };
    if ext.is_empty() {
        format!("{stem}{suffix}")
    } else {
        format!("{stem}{suffix}.{ext}")
    }
}
