//! Open the attachment journal before scanning the working directory.
//! A device can have several unpublished versions of a single filename.
//! Rescanning that file would recover only the latest bytes and assign
//! a different packet ID, so it cannot repair a missing queue.
//!
//!    new profile   -> create tables + seed + identity in one transaction
//!    old profile   -> verify original tables -> install newer indexes
//!    lost journal  -> stop before a scan or a network request
//!
//! The directory itself is not proof of an earlier open. Pairing can
//! place seed.json here, and a note can save a pack before the media
//! worker starts. A separate empty marker remembers a successful open
//! even if a restore later omits the entire SQLite file.

use super::{crypto, seed, Result};
use crate::{checkpoint::Stream::Media, queue_time::Queue};
use rusqlite::{Connection, OpenFlags, TransactionBehavior};
use std::{fs::File, io::ErrorKind, path::Path};

const INCOMPLETE: &str = "Incomplete attachment journal. Restore the original orbit-media folder.";

pub(super) fn open(private: &Path, secret: &str) -> Result<Connection> {
    let marker = private.join("journal.initialized");
    let established = marker.try_exists()?;
    let path = private.join("state.sqlite");
    let mut flags = OpenFlags::default();
    if established {
        // Removing CREATE also covers a file disappearing between the
        // existence check and SQLite opening its descriptor.
        if !path.try_exists()? {
            return Err(INCOMPLETE.into());
        }
        flags.remove(OpenFlags::SQLITE_OPEN_CREATE);
    }
    let mut db = Connection::open_with_flags(path, flags)?;
    db.execute_batch(
        "PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF;",
    )?;
    // A foreground status read and the background scanner can both be
    // the first caller. Serialize inspection with schema installation.
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let identity = crypto::digest(secret.as_bytes());
    let fresh = inspect(&tx, established, &identity)?;
    tx.execute_batch(include_str!("schema.sql"))?;
    if fresh {
        tx.execute("INSERT INTO stream VALUES(1,?1,0)", [&identity])?;
        seed::initialize(&tx, private)?;
    }
    Queue::Media.install(&tx)?;
    Media.install(&tx)?;
    tx.commit()?;

    // Publish only after commit. If interrupted here, the next open sees
    // an intact legacy journal and can finish creating the marker.
    if !established {
        match File::create_new(marker) {
            Ok(file) => file.sync_all()?,
            Err(error) if error.kind() == ErrorKind::AlreadyExists => {}
            Err(error) => return Err(error.into()),
        }
    }
    Ok(db)
}

// These seven tables were present in the first media format. Later
// additions such as partial_seek and orbit_checkpoint can be rebuilt
// from retained receipts and must remain optional during upgrade.
fn inspect(db: &Connection, established: bool, identity: &str) -> Result<bool> {
    let (tables, required) = db.query_row(
        "SELECT count(*), count(*) FILTER (WHERE name IN
          ('stream','files','outbox','received','partial','install','conflicts'))
         FROM main.sqlite_schema WHERE type='table'",
        [],
        |row| Ok((row.get::<_, usize>(0)?, row.get::<_, usize>(1)?)),
    )?;
    if tables == 0 && !established {
        return Ok(true);
    }
    if required != 7 {
        return Err(INCOMPLETE.into());
    }
    // The last receipt and the saved position always commit together.
    // Use the cursor index so reopening does not walk a long offline log.
    let saved: Option<String> = db.query_row(
        "SELECT CASE WHEN count(*)=1 AND singleton=1 AND
            typeof(cursor)='integer' AND cursor>=0 AND
            cursor=coalesce((SELECT max(cursor) FROM received),0)
         THEN identity END FROM stream",
        [],
        |row| row.get(0),
    )?;
    match saved {
        None => Err(INCOMPLETE.into()),
        Some(value) if value != identity => Err("Media belongs to a different collection.".into()),
        Some(_) => Ok(false),
    }
}
