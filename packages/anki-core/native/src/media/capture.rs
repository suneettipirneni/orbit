//! A touched file becomes a sealed, retryable sequence in one SQLite
//! transaction. A file changed during capture is retried from scratch.
//!
//! A scan may find a sound clip while an editor is replacing it. Reading
//! the first half of the old file and the rest of the new one would produce
//! a broken clip that no user saved. Treat the entire sequence as one unit
//! and retry when the source changes. Once recorded, resend the saved bytes
//! even if the filename now points to something else.

use super::{
    crypto::{self, Header, CHUNK},
    state::Store,
    valid_name, Result,
};
use ring::digest;
use rusqlite::{params, OptionalExtension};
use std::{
    collections::HashMap,
    fs::{self, File, Metadata},
    io::{Read, Seek},
    path::Path,
};

pub(super) fn stamp(m: &Metadata) -> String {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        format!(
            "{}:{}:{}:{}:{}",
            m.dev(),
            m.ino(),
            m.ctime(),
            m.ctime_nsec(),
            m.len()
        )
    }
    #[cfg(not(unix))]
    {
        format!("{:?}:{}", m.modified(), m.len())
    }
}

pub fn hash(file: &mut File) -> Result<String> {
    let mut h = digest::Context::new(&digest::SHA256);
    let mut buf = vec![0; CHUNK];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        h.update(&buf[..n]);
    }
    Ok(hex::encode(h.finish()))
}

pub fn inspect(path: &Path) -> Result<(String, Option<File>)> {
    let meta = match path.symlink_metadata() {
        Ok(m) if m.is_file() => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok((String::new(), None)),
        _ => return Err("Expected a regular media file.".into()),
    };
    let mut file = File::open(path)?;
    if stamp(&file.metadata()?) != stamp(&meta) {
        return Err("Media changed while opening.".into());
    }
    let digest = hash(&mut file)?;
    file.rewind()?;
    if stamp(&file.metadata()?) != stamp(&meta) {
        return Err("Media changed while hashing.".into());
    }
    Ok((digest, Some(file)))
}

pub fn record(store: &Store, name: &str) -> Result<()> {
    let path = store.media.join(name);
    let observed = match path.symlink_metadata() {
        Ok(m) if m.is_file() => Some(stamp(&m)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        _ => return Err("Expected a regular media file.".into()),
    };
    let (local, old_stamp): (String, Option<String>) = store
        .db
        .query_row("SELECT local,stamp FROM files WHERE name=?1", [name], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .optional()?
        .unwrap_or_default();
    if old_stamp == observed && (observed.is_some() || local.is_empty()) {
        return Ok(());
    }
    let (current, mut file) = inspect(&path)?;
    let tx = store.db.unchecked_transaction()?;
    if current != local {
        let size = file
            .as_ref()
            .map(|f| f.metadata().map(|m| m.len()))
            .transpose()?
            .unwrap_or(0);
        // A change discovered by scanning has no earlier saved job.
        // Read the clock once so all chunks start at the same time.
        let now = tx.query_row("SELECT unixepoch()", [], |row| row.get(0))?;
        queue(
            store,
            name,
            &local,
            &current,
            size,
            file.as_mut(),
            Some(now),
        )?;
    }
    if let Some(f) = file {
        if Some(stamp(&f.metadata()?)) != observed
            || Some(stamp(&path.symlink_metadata()?)) != observed
        {
            return Err("Media changed while staging.".into());
        }
    }
    tx.execute(
        "INSERT INTO files VALUES(?1,?2,?3,'')
         ON CONFLICT(name) DO UPDATE SET local=excluded.local,stamp=excluded.stamp",
        params![name, current, observed],
    )?;
    tx.commit()?;
    Ok(())
}

// Both the directory scanner and the collection handoff seal the same
// packet format. The caller commits the packets and its checkpoint together.
pub(super) fn queue(
    store: &Store,
    name: &str,
    local: &str,
    current: &str,
    size: u64,
    mut file: Option<&mut File>,
    queued_at: Option<i64>,
) -> Result<()> {
    super::seed::discard(store, name)?;
    let mut digest = digest::Context::new(&digest::SHA256);
    let mut header = Header {
        transfer: hex::encode(crypto::random()?),
        name: name.into(),
        base: local.to_owned(),
        hash: current.to_owned(),
        size,
        offset: 0,
    };
    let mut buf = vec![0; CHUNK];
    // A zero-byte attachment has the digest of empty content. Only a
    // missing file produces an empty digest (a deletion tombstone).
    loop {
        let n = (size - header.offset).min(CHUNK as u64) as usize;
        if let Some(f) = file.as_mut() {
            f.read_exact(&mut buf[..n])?;
            digest.update(&buf[..n]);
        }
        let packet = crypto::seal(&store.key, &header, &buf[..n])?;
        store.db.execute(
            "INSERT INTO outbox(id,body,name,queued_at) VALUES(?1,?2,?3,?4)",
            params![packet.id, packet.body, name, queued_at],
        )?;
        header.offset += n as u64;
        if header.offset == size {
            break;
        }
    }
    // A corrupt pack or a working file modified while sealing cannot
    // publish even the first chunk of the transfer.
    if !current.is_empty() && hex::encode(digest.finish()) != current {
        return Err("Damaged saved attachment.".into());
    }
    Ok(())
}

/// Returns true when staging paused to let the transport drain a batch.
pub fn scan(store: &Store, incremental: bool) -> Result<bool> {
    // The network path drains a bounded batch, then checks the scheduler
    // again. A manual inventory still seals the entire directory.
    if incremental
        && store
            .db
            .query_row("SELECT EXISTS(SELECT 1 FROM outbox)", [], |r| {
                r.get::<_, bool>(0)
            })?
    {
        return Ok(true);
    }
    let mut staged = 0;
    let mut bytes = 0u64;
    // Skip redundant directory walks between chunks of a large backlog.
    // A rename/add/delete changes the directory stamp immediately. The
    // idle pass also detects files edited in place and missed wakeups.
    // During initial downloads the installer advances this stamp only
    // for files it published itself. A user addition still wakes the scan.
    let directory_stamp = stamp(&store.media.metadata()?);
    if store.db.query_row(
        "SELECT (EXISTS(SELECT 1 FROM scans WHERE stamp=?1 AND checked>unixepoch()-5)
         AND (EXISTS(SELECT 1 FROM outbox) OR EXISTS(SELECT 1 FROM partial)))
         OR (?2 AND EXISTS(SELECT 1 FROM scans WHERE stamp=?1 AND checked=unixepoch() AND EXISTS(SELECT 1 FROM initial)))",
        params![directory_stamp,incremental],
        |r| r.get::<_, bool>(0),
    )? {
        return Ok(false);
    }
    // Read known stamps once. A warm pass costs one directory walk and
    // one index scan, with no per-file SQLite queries or content reads.
    let mut previous = store
        .db
        .prepare("SELECT name,stamp FROM files WHERE local!=''")?
        .query_map([], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?))
        })?
        .collect::<rusqlite::Result<HashMap<_, _>>>()?;
    for entry in fs::read_dir(&store.media)? {
        let entry = entry?;
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        let last = previous.remove(&name).flatten();
        if !valid_name(&name) || !entry.file_type()?.is_file() {
            continue;
        }
        if let Some(last) = last {
            if last == stamp(&entry.metadata()?) {
                continue;
            }
        }
        record(store, &name)?;
        if incremental {
            staged += 1;
            bytes = bytes.saturating_add(entry.metadata()?.len());
            // A single file remains one atomic capture. Never mark a partial
            // walk complete or infer deletions from the unvisited suffix.
            if (staged >= 64 || bytes >= 2 * 1024 * 1024)
                && store
                    .db
                    .query_row("SELECT EXISTS(SELECT 1 FROM outbox)", [], |r| {
                        r.get::<_, bool>(0)
                    })?
            {
                return Ok(true);
            }
        }
    }
    // Never infer deletions from a partial or failed listing.
    for name in previous.into_keys() {
        if !store.media.join(&name).try_exists()? {
            record(store, &name)?;
        }
    }
    store.db.execute(
        "INSERT OR REPLACE INTO scans VALUES(1,?1,unixepoch())",
        [directory_stamp],
    )?;
    Ok(false)
}
