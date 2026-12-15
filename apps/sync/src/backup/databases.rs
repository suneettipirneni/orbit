//! SQLite can commit a grade to a separate file called a write-ahead
//! log (WAL). A copy of stream.sqlite alone could lose that grade.
//! Even three correct copies can describe different points in time.
//! Imagine a device being revoked between saving access and saving edits.
//!
//!    reserve writers   pin readers   release writers     copy pages
//!    reviews [---------*-------------]                   ------->
//!    media      [------*-------------]                     ------->
//!    access        [---*-------------]                       ------->
//!
//! BEGIN IMMEDIATE temporarily keeps new writes out of each database.
//! A second connection starts a read transaction on each while all
//! three are quiet. The first SELECT pins its view. Those readers
//! continue seeing the same pages after we release the writers, even
//! as new changes arrive. Later changes belong to the next backup.
//!
//! https://sqlite.org/isolation.html describes the WAL reader guarantee.

#[cfg(test)]
#[path = "databases_test.rs"]
mod tests;

use super::{files, Result};
use crate::schema::{ATTACHMENTS, SEED};
use rusqlite::{Connection, OpenFlags, MAIN_DB};
use std::{path::Path, time::Duration};

// The third file deliberately has a different name in a backup. The
// server requires access.sqlite to start a per-device collection. It
// must never serve a partial restore or use the archived grants directly.
pub(super) const ARCHIVE: [&str; 3] = ["stream.sqlite", ATTACHMENTS.database, "grants.sqlite"];
const LIVE: [&str; 3] = ["stream.sqlite", ATTACHMENTS.database, "access.sqlite"];

fn open(path: &Path, mode: OpenFlags) -> Result<Connection> {
    // A system path such as /var on macOS can itself be a link.
    // Resolve the operator's directory, but never the database filename.
    let root = path
        .parent()
        .ok_or("Missing database directory.")?
        .canonicalize()?;
    let file = path.file_name().ok_or("Missing database filename.")?;
    let db = Connection::open_with_flags(root.join(file), mode | OpenFlags::SQLITE_OPEN_NOFOLLOW)?;
    db.busy_timeout(Duration::from_millis(250))?;
    db.execute_batch("PRAGMA trusted_schema=OFF")?;
    Ok(db)
}

fn pin(root: &Path) -> Result<Vec<Connection>> {
    let mut reservations = Vec::new();
    for name in LIVE {
        let db = open(&root.join(name), OpenFlags::SQLITE_OPEN_READ_WRITE)?;
        let mode: String = db.query_row("PRAGMA journal_mode", [], |row| row.get(0))?;
        if mode != "wal" {
            return Err("Run the current relay once before backing up its WAL databases.".into());
        }
        db.execute_batch("BEGIN IMMEDIATE")?;
        reservations.push(db);
    }

    let mut readers = Vec::new();
    for name in LIVE {
        let db = open(&root.join(name), OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        db.execute_batch("BEGIN")?;
        db.query_row("SELECT count(*) FROM sqlite_schema", [], |_| Ok(()))?;
        readers.push(db);
    }
    // No disk copy under the writer reservations. Dropping a connection
    // also rolls back its empty transaction on every failure path above.
    drop(reservations);
    Ok(readers)
}

pub(super) fn save(root: &Path, archive: &Path) -> Result<()> {
    if !root.join("access.sqlite").try_exists()? {
        return Err("A live backup requires per-device access. Stop a legacy relay before copying its full directory.".into());
    }
    for (reader, name) in pin(root)?.into_iter().zip(ARCHIVE) {
        let path = archive.join(name);
        files::new_file(&path)?;
        reader.backup(MAIN_DB, &path, None)?;
        drop(reader);
        // Make the snapshot independent of any sidecar files. Perform
        // the integrity check on this copy so live writes can continue.
        let copy = open(&path, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
        let mode: String = copy.query_row("PRAGMA journal_mode=DELETE", [], |r| r.get(0))?;
        let check: String = copy.query_row("PRAGMA quick_check", [], |r| r.get(0))?;
        if mode != "delete" || check != "ok" {
            return Err("Unable to verify standalone SQLite backup.".into());
        }
        if name == "grants.sqlite" {
            let count: i64 = copy.query_row(
                "SELECT count(*) FROM grants WHERE role='owner' AND revoked IS NULL",
                [],
                |r| r.get(0),
            )?;
            if count != 1 {
                return Err("Missing access registry owner.".into());
            }
        } else {
            let cursor = crate::log::Log::backup_position(&copy)?;
            println!("{name} through position {cursor}");
        }
        copy.close().map_err(|(_, error)| error)?;
        files::sync(&path)?;
    }
    Ok(())
}

pub(super) fn check_inventory(target: &Path) -> Result<()> {
    let db = open(
        &target.join("stream.sqlite"),
        OpenFlags::SQLITE_OPEN_READ_ONLY,
    )?;
    crate::log::Log::check_archive_inventory(&db, &target.join(SEED.directory))
        .map_err(|_| "Missing or invalid archived history. Keep the original relay.")?;
    Ok(())
}

// Application code selects the two streams and owns publication.
// All storage layout decisions stay inside the generic engine.
pub(super) fn pack(target: &Path, proof: Option<super::retention::Policy<'_>>) -> Result<()> {
    for name in ["stream.sqlite", ATTACHMENTS.database] {
        let path = target.join(name);
        let before = path.metadata()?.len();
        let mut copy = open(&path, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
        let objects = target.join(SEED.directory);
        crate::log::Log::attach_archive(&copy, &objects)?;
        let cursor = crate::log::Log::pack_snapshot(&mut copy).map_err(|error| {
            format!("Cannot pack {name} due to invalid log history or a storage error ({error})")
        })?;
        if let ("stream.sqlite", Some(file)) = (name, proof) {
            let grants = open(
                &target.join("grants.sqlite"),
                OpenFlags::SQLITE_OPEN_READ_ONLY,
            )?;
            super::retention::apply(&mut copy, &grants, &objects, file)?;
        }
        copy.close().map_err(|(_, error)| error)?;
        files::sync(&path)?;
        let after = path.metadata()?.len();
        println!("Packed {name} through position {cursor} ({before} -> {after} bytes)");
    }
    Ok(())
}

// Only private copies go through these conversions. Readers can keep
// using the live relay even if storage is slow or unavailable.
pub(super) async fn hydrate(source: &Path, archive: &Path) -> Result<()> {
    let path = archive.join(ATTACHMENTS.database);
    let mut copy = open(&path, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
    if crate::log::Log::has_external_media(&copy)? {
        let crate::snapshot::Objects::Cloud(store) = crate::snapshot::Objects::open(source)? else {
            return Err("Set ORBIT_BLOB_URL to back up offloaded media.".into());
        };
        crate::log::Log::hydrate_media(&mut copy, &store)
            .await
            .map_err(|_| "Could not recover offloaded media. Check the bucket and credentials.")?;
        copy.close().map_err(|(_, e)| e)?;
        files::sync(&path)?;
    }
    Ok(())
}

pub(super) async fn offload(target: &Path) -> Result<()> {
    let crate::snapshot::Objects::Cloud(store) = crate::snapshot::Objects::open(target)? else {
        return Err("Set ORBIT_BLOB_URL to offload media.".into());
    };
    let path = target.join(ATTACHMENTS.database);
    let mut copy = open(&path, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
    crate::log::Log::offload_media(&mut copy, &store, &ATTACHMENTS)
        .await
        .map_err(|_| "Could not offload media. Keep the original backup.")?;
    copy.close().map_err(|(_, e)| e)?;
    files::sync(&path)
}

pub(super) fn restrict_access(path: &Path, registry: Option<&Path>) -> Result<()> {
    let mut db = open(path, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
    let mut source = registry
        .map(|root| {
            open(
                &root.join("access.sqlite"),
                OpenFlags::SQLITE_OPEN_READ_ONLY,
            )
        })
        .transpose()?;
    let carried = crate::access::recovery::restrict(&mut db, source.as_mut())?;
    db.close().map_err(|(_, error)| error)?;
    files::sync(path)?;
    if registry.is_some() {
        println!("Carried forward {carried} additional device revocations.");
    }
    Ok(())
}
