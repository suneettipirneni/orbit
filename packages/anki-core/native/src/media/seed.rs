//! An initial attachment has a confirmed hash before we have its bytes.
//! Only materialized files have a nonempty local hash. The scanner can
//! therefore tell an unrequested file from an offline deletion.
//!
//! A seed is the starting copy shared during pairing. The new device can
//! know that a file should exist before it has downloaded the contents.
//! For a missing cat.jpg, distinguish "never downloaded" from "previously
//! installed and then removed". Only the second is evidence of a deletion.
//! Getting this wrong could delete the original while a new phone sets up.

use super::{capture, crypto, seed_queue::Queue, state::Store, valid_name, Result};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Deserialize;
use std::{fs, path::Path};

#[derive(Deserialize)]
struct Seed {
    name: String,
    sha256: String,
    // Older readers interpret "chunks" as an instruction to install a
    // missing file. Keep the fallback distinct so opening an eager seed
    // in an older build cannot mistake a user deletion for a download.
    chunks: Option<Vec<String>>,
    #[serde(rename = "recoveryChunks")]
    recovery_chunks: Option<Vec<String>>,
    size: Option<i64>,
}

pub fn initialize(db: &Connection, private: &Path) -> Result<()> {
    let seed = private.join("seed.json");
    if !seed.try_exists()? {
        return Ok(());
    }
    let files: Vec<Seed> = serde_json::from_slice(&fs::read(seed)?)?;
    for f in files {
        if !crypto::valid_digest(&f.sha256) {
            return Err("Invalid seed digest.".into());
        }
        if !valid_name(&f.name) {
            continue;
        }
        let mut local = f.sha256.as_str();
        let deferred = f.chunks.is_some();
        if deferred && f.recovery_chunks.is_some() {
            return Err("Ambiguous initial attachment.".into());
        }
        if let Some(chunks) = f.chunks.or(f.recovery_chunks) {
            let size = f.size.ok_or("Missing initial attachment size.")?;
            if size <= 0 || chunks.is_empty() || chunks.iter().any(|id| !crypto::valid_digest(id)) {
                return Err("Invalid initial attachment.".into());
            }
            let list = serde_json::to_string(&chunks)?;
            if deferred {
                local = "";
                db.execute(
                    "INSERT INTO initial(name,hash,size,chunks,next) VALUES(?1,?2,?3,?4,?5)",
                    params![f.name, f.sha256, size, list, chunks[0]],
                )?;
            } else {
                db.execute(
                    "INSERT INTO seed_fallback VALUES(?1,?2,?3,?4)",
                    params![f.name, f.sha256, size, list],
                )?;
            }
        }
        db.execute(
            "INSERT INTO files VALUES(?1,?2,NULL,?3)",
            params![f.name, local, f.sha256],
        )?;
    }
    Ok(())
}

// Active cards take priority even if a large unrelated file is incomplete.
// A failed object goes to the back until every other file has had a turn.
pub fn next(store: &Store, names: &[String]) -> Result<Option<String>> {
    let db = &store.db;
    let first = db
        .query_row(
            "SELECT next,failures FROM initial ORDER BY failures,rowid LIMIT 1",
            [],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)),
        )
        .optional()?;
    // Live files win ties. If the only live file keeps failing, give
    // private recovery a turn instead of starving it behind a broken URL.
    let failures = first.as_ref().map_or(i64::MAX, |(_, failures)| *failures);
    if failures > 0 {
        if let Some(id) = db.query_row(
            "SELECT next FROM archived_seed WHERE failures < ?1 ORDER BY failures,rowid LIMIT 1",
            [failures], |row| row.get(0),
        ).optional()? {
            return Ok(Some(id));
        }
    }
    let Some((id, failures)) = first else {
        return Ok(None);
    };
    for name in names {
        if let Some(urgent) = db
            .query_row(
                "SELECT next FROM initial WHERE name=?1 AND failures<=?2",
                params![name, failures],
                |r| r.get(0),
            )
            .optional()?
        {
            return Ok(Some(urgent));
        }
    }
    Ok(Some(id))
}

// A local edit or preview takes the working filename before the relay
// has ordered the change. Stop live installs, but keep the verified prefix
// with its manifest. Neither can become history until replay gives the
// replacement a cursor. All three writes share the caller's transaction.
pub fn hold(store: &Store, name: &str) -> Result<()> {
    let db = &store.db;
    if db.execute(
        "INSERT INTO seed_fallback SELECT name,hash,size,chunks FROM initial WHERE name=?1",
        [name],
    )? > 0
    {
        db.execute(
            "INSERT INTO seed_prefix SELECT name,next,position,offset FROM initial
             WHERE name=?1 AND offset>0",
            [name],
        )?;
        db.execute("DELETE FROM initial WHERE name=?1", [name])?;
    }
    Ok(())
}

const PREFIXES: super::retirement::Retirement = super::retirement::Retirement {
    record: "INSERT OR REPLACE INTO retired_seed(name) VALUES(?1)",
    ready: "SELECT name FROM retired_seed r
            WHERE NOT EXISTS (SELECT 1 FROM initial WHERE name=r.name)
              AND NOT EXISTS (SELECT 1 FROM seed_prefix WHERE name=r.name)
              AND NOT EXISTS (SELECT 1 FROM archived_seed WHERE name=r.name)
            ORDER BY seq LIMIT ?1",
    forget: "DELETE FROM retired_seed WHERE name=?1",
    filename: |name| valid_name(name).then(|| part_name(name)),
};

// A private recovery may still own the prefix after ordered replay.
// Only retire the file when the receipt makes it redundant.
pub fn retire(store: &Store, name: &str) -> Result<bool> {
    let db = &store.db;
    let live = db.execute("DELETE FROM initial WHERE name=?1", [name])?;
    let held = db.execute("DELETE FROM seed_fallback WHERE name=?1", [name])?;
    let prefix = held > 0 && db.execute("DELETE FROM seed_prefix WHERE name=?1", [name])? > 0;
    if live == 0 && !prefix {
        return Ok(false);
    }
    if db.query_row(
        "SELECT EXISTS(SELECT 1 FROM archived_seed WHERE name=?1)",
        [name],
        |r| r.get::<_, bool>(0),
    )? {
        return Ok(false);
    }
    PREFIXES.record(db, name)?;
    Ok(true)
}

pub fn retry_cleanup(store: &Store) {
    PREFIXES.retry(&store.db, &store.private);
}

fn part_name(name: &str) -> String {
    format!("seed-{}.part", crypto::digest(name.as_bytes()))
}

fn part(store: &Store, name: &str) -> std::path::PathBuf {
    store.private.join(part_name(name))
}

// Recovery must restart an interrupted file from zero if its partial bytes
// disappeared. Keep every other file's checkpoint and the ordered cursor.
pub fn failed(store: &Store, id: &str) -> Result<()> {
    let tx = store.db.unchecked_transaction()?;
    let Some(queue) = Queue::lookup(&tx, id)? else {
        return Ok(());
    };
    let table = queue.table();
    if let Some(name) = tx
        .query_row(
            &format!("SELECT name FROM {table} WHERE next=?1"),
            [id],
            |r| r.get::<_, String>(0),
        )
        .optional()?
    {
        let offset = tx.query_row(
            &format!("SELECT offset FROM {table} WHERE name=?1"),
            [&name],
            |r| r.get::<_, u64>(0),
        )?;
        if offset > 0 && fs::metadata(part(store, &name)).map_or(true, |m| m.len() < offset) {
            tx.execute(&format!("UPDATE {table} SET offset=0,position=0,next=json_extract(chunks,'$[0]') WHERE name=?1"),[&name])?;
        }
        tx.execute(
            &format!("UPDATE {table} SET failures=failures+1 WHERE name=?1"),
            [name],
        )?;
    }
    tx.commit()?;
    Ok(())
}

pub fn complete(store: &Store, id: &str, secret: &str) -> Result<Option<String>> {
    let tx = store.db.unchecked_transaction()?;
    let Some(queue) = Queue::lookup(&tx, id)? else {
        return Ok(None);
    };
    let table = queue.table();
    let row = tx
        .query_row(
            &format!("SELECT name,hash,size,offset,position,chunks FROM {table} WHERE next=?1"),
            [id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, u64>(2)?,
                    r.get::<_, u64>(3)?,
                    r.get::<_, usize>(4)?,
                    r.get::<_, String>(5)?,
                ))
            },
        )
        .optional()?;
    let Some((name, hash, size, offset, position, list)) = row else {
        return Ok(None);
    };
    let ids: Vec<String> = serde_json::from_str(&list)?;
    if !valid_name(&name)
        || !crypto::valid_digest(&hash)
        || ids.get(position).map(String::as_str) != Some(id)
    {
        return Err("Invalid initial media checkpoint.".into());
    }
    // A new local file may arrive during the network wait. Don't even
    // create an install intent if the user has already supplied the path.
    // An archive never touches the working path, even when a new file
    // with the same name arrives while a chunk is in flight.
    if queue == Queue::Live
        && (store.media.join(&name).symlink_metadata().is_ok() || store.has_pending(&name)?)
    {
        hold(store, &name)?;
        tx.commit()?;
        return Ok(None);
    }
    let bytes = super::seed_chunk::open(store, id, secret)?;
    let end = offset
        .checked_add(bytes.len() as u64)
        .ok_or("Invalid attachment size.")?;
    let next = ids.get(position + 1);
    if end > size || (end == size) != next.is_none() {
        return Err("Unexpected initial attachment size.".into());
    }
    let path = part(store, &name);
    if super::staging::length(&path)? < offset {
        return Err("Missing initial media prefix.".into());
    }
    super::staging::append(&path, offset, &bytes)?;
    let mut history = None;
    if let Some(next) = next {
        tx.execute(
            &format!(
                "UPDATE {table} SET offset=?2,position=position+1,next=?3,failures=0 WHERE name=?1"
            ),
            params![name, end, next],
        )?;
    } else {
        if capture::hash(&mut fs::File::open(&path)?)? != hash {
            fs::remove_file(path)?;
            return Err("Initial attachment checksum mismatch.".into());
        }
        fs::rename(path, store.private.join(&hash))?;
        queue.finish(&tx, &name, &hash)?;
        // The change already advanced the ordered cursor. Only now
        // can an editor read its saved version, potentially many pages
        // back. Use a separate key from "media:<name>" so a reviewer
        // never mistakes private history for a newly installed file.
        if queue == Queue::Archive {
            history = Some(format!("media-history:{name}"));
        }
    }
    tx.commit()?;
    Ok(history)
}
