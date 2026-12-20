//! A crash after sealing but before the collection drops a job must not
//! enqueue the old bytes again, even if a later version already synced.
//!
//! The collection and media databases cannot finish a single shared
//! transaction. Arrange the two commits so failure can only repeat work.
//!
//! ```text
//! collection DB   keep job J ------------------------> remove J
//! media DB                    save packets + mark J
//!                                           ^
//!                              crash here can repeat J
//! ```
//!
//! On retry the mark proves that J has already become queued packets.
//! It must survive their eventual upload, since the collection might still
//! hold the original job after those packets have left the media outbox.

use super::{capture, crypto, jobs::Job, state::Store, valid_name, Result};
use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};
use std::{
    fs::File,
    io::{Seek, SeekFrom},
};

pub(super) fn stage(store: &Store, jobs: Vec<Job>) -> Result<Value> {
    let mut tx = store.db.unchecked_transaction()?;
    let mut ids = Vec::new();
    for job in jobs {
        if !valid_name(&job.name)
            || !super::jobs::valid_pack(&job.pack)
            || !crypto::valid_digest(&job.hash)
        {
            return Err("Invalid attachment descriptor.".into());
        }
        let fresh = tx.execute("INSERT OR IGNORE INTO staged(id) VALUES(?1)", [&job.id])?;
        ids.push(job.id.clone());
        if fresh == 0 {
            continue;
        }
        let local: String = tx
            .query_row("SELECT local FROM files WHERE name=?1", [&job.name], |r| {
                r.get(0)
            })
            .optional()?
            .unwrap_or_default();
        // The directory watcher may have captured these bytes already.
        if local == job.hash {
            continue;
        }
        // A staging file might have been lost during restore. Retry with
        // the working copy only if its exact size and digest still match.
        // Roll back any partially sealed chunks before the second read.
        let mut attempt = tx.savepoint()?;
        if let Err(error) = seal_saved(store, &job, &local) {
            attempt.rollback()?;
            let (hash, mut file) = capture::inspect(&store.media.join(&job.name))?;
            if hash != job.hash {
                return Err(error);
            }
            capture::queue(
                store,
                &job.name,
                &local,
                &hash,
                job.size,
                file.as_mut(),
                job.queued_at,
            )?;
        }
        attempt.commit()?;
        // Never claim to have observed the working path. A replacement or
        // deletion after the save must follow the saved version in order.
        tx.execute(
            "INSERT INTO files VALUES(?1,?2,NULL,'')
            ON CONFLICT(name) DO UPDATE SET local=excluded.local,stamp=NULL",
            params![job.name, job.hash],
        )?;
        tx.execute("DELETE FROM scans", [])?;
    }
    tx.commit()?;
    Ok(json!({"ids":ids}))
}

fn seal_saved(store: &Store, job: &Job, local: &str) -> Result<()> {
    let path = store.private.join(format!("save-{}.pack", job.pack));
    if !path.symlink_metadata()?.is_file() {
        return Err("Invalid saved attachment.".into());
    }
    let mut file = File::open(path)?;
    file.seek(SeekFrom::Start(job.offset))?;
    capture::queue(
        store,
        &job.name,
        local,
        &job.hash,
        job.size,
        Some(&mut file),
        job.queued_at,
    )
}
