//! Snapshot each collection transaction in one private file. Flushing each
//! attachment separately makes a deck import pay one disk sync per file.
//!
//! A job must refer to the image that existed when the edit was saved.
//! Reading the live path later could pick up an unrelated replacement.
//! Store that version now. Group the saved bytes in a pack and record the
//! offset and length of each item so the worker can read just one attachment
//! without loading the rest of a large import.

use super::{capture::stamp, crypto, directory, valid_name};
use ring::digest;
use rusqlite::{params, Connection, Error::InvalidQuery, Result};
use std::{
    collections::BTreeSet,
    fs::{self, File, OpenOptions},
    io::{ErrorKind, Read, Write},
    path::{Path, PathBuf},
};

pub(crate) fn references(fields: &str, names: &mut BTreeSet<String>) {
    if fields.contains(['<', '[']) {
        anki::text::orbit_paths::visit(fields, |name| {
            if valid_name(name) {
                names.insert(name.to_owned());
            }
        });
    }
}

pub(crate) fn template_references(
    config: &anki_proto::notetypes::notetype::template::Config,
    names: &mut BTreeSet<String>,
) {
    for face in [
        &config.q_format,
        &config.a_format,
        &config.q_format_browser,
        &config.a_format_browser,
    ] {
        anki::text::orbit_paths::visit(face, |name| {
            // A field placeholder describes many possible paths. Opening
            // its literal spelling could save an unrelated local file.
            if !name.contains("{{") && valid_name(name) {
                names.insert(name.to_owned());
            }
        });
    }
}

pub(crate) fn css_references(css: &str, names: &mut BTreeSet<String>) {
    for name in anki::text::orbit_paths::css_imports(css) {
        if valid_name(name) {
            names.insert(name.to_owned());
        }
    }
}

// The caller still owns the savepoint. Until it commits, no job can
// expose this file to the uploader. Hard links would alias in-place edits.
pub(crate) fn save(db: &Connection, names: BTreeSet<String>) -> Result<()> {
    if names.is_empty() {
        return Ok(());
    }
    let media = Path::new(db.path().ok_or(InvalidQuery)?).with_extension("media");
    let mut pack = None;
    for name in names {
        append(db, &media, name, &mut pack).map_err(|_| InvalidQuery)?;
    }
    if let Some(mut pack) = pack {
        pack.flush().map_err(|_| InvalidQuery)?;
    }
    Ok(())
}

fn append(
    db: &Connection,
    media: &Path,
    name: String,
    pack: &mut Option<Pack>,
) -> super::Result<()> {
    let path = media.join(&name);
    let meta = match path.symlink_metadata() {
        Ok(meta) if meta.is_file() => meta,
        Ok(_) => return Ok(()),
        // Existing notes can refer to files that have not downloaded yet.
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(e.into()),
    };
    let expected = stamp(&meta);
    // This cache lives only for the open collection. A rollback also
    // reverts the stamp, so a failed save can never poison the next one.
    if db
        .prepare_cached(
            "SELECT EXISTS(SELECT 1 FROM orbit_saved_media WHERE name=?1 AND stamp=?2)",
        )?
        .query_row(params![name, expected], |r| r.get::<_, bool>(0))?
    {
        return Ok(());
    }
    if pack.is_none() {
        *pack = Some(Pack::new(media)?);
    }
    let pack = pack.as_mut().ok_or("Missing attachment pack.")?;
    let mut input = File::open(&path)?;
    if stamp(&input.metadata()?) != expected {
        return Err("Attachment changed while opening.".into());
    }
    let mut digest = digest::Context::new(&digest::SHA256);
    let size = meta.len();
    let mut remaining = size;
    while remaining > 0 {
        let n = remaining.min(pack.buffer.len() as u64) as usize;
        input.read_exact(&mut pack.buffer[..n])?;
        digest.update(&pack.buffer[..n]);
        pack.output.write_all(&pack.buffer[..n])?;
        remaining -= n as u64;
    }
    if stamp(&input.metadata()?) != expected || stamp(&path.symlink_metadata()?) != expected {
        return Err("Attachment changed while saving.".into());
    }
    let id = hex::encode(crypto::random()?);
    let hash = hex::encode(digest.finish());
    db.prepare_cached(
        "INSERT INTO orbit_media_jobs(id,name,hash,size,pack,offset,queued_at) VALUES(?1,?2,?3,?4,?5,?6,unixepoch())",
    )?
    .execute(params![id, name, hash, size, pack.id, pack.offset])?;
    db.prepare_cached("INSERT OR REPLACE INTO orbit_saved_media VALUES(?1,?2)")?
        .execute(params![name, expected])?;
    pack.offset += size;
    Ok(())
}

struct Pack {
    id: String,
    path: PathBuf,
    output: File,
    offset: u64,
    buffer: Vec<u8>,
    flushed: bool,
}

impl Pack {
    fn new(media: &Path) -> super::Result<Self> {
        if !media.symlink_metadata()?.is_dir() {
            return Err("Invalid media directory.".into());
        }
        let private = media.with_file_name("orbit-media");
        directory(&private)?;
        let id = hex::encode(crypto::random()?);
        let path = private.join(format!("save-{id}.pack"));
        let mut options = OpenOptions::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let output = options.create_new(true).write(true).open(&path)?;
        Ok(Self {
            id,
            path,
            output,
            offset: 0,
            buffer: vec![0; crypto::CHUNK],
            flushed: false,
        })
    }

    fn flush(&mut self) -> super::Result<()> {
        self.output.sync_all()?;
        #[cfg(unix)]
        File::open(self.path.parent().ok_or("Missing attachment directory.")?)?.sync_all()?;
        self.flushed = true;
        Ok(())
    }
}

impl Drop for Pack {
    fn drop(&mut self) {
        if !self.flushed {
            let _ = fs::remove_file(&self.path);
        }
    }
}
