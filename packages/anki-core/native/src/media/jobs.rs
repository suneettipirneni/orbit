//! This table belongs to the collection savepoint. Only a committed
//! descriptor can authorize the media worker to publish a saved object.
//! A rollback can leave an unreferenced file, never a sendable job.
//!
//! A job is a small description of where a saved file lives and which
//! bytes to read. The collection owns these descriptions until the media
//! worker confirms receipt. Passing a job across the queue leaves the file
//! on disk, so a long video does not have to cross the JavaScript bridge
//! while the next card waits for the collection.

use super::priority;
use rusqlite::{params, Connection, Error::InvalidQuery, OptionalExtension, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::BTreeSet, fs, path::Path};

const LIMIT: usize = 64;
const BUDGET: u64 = 2 * 1024 * 1024;

#[derive(Serialize, Deserialize)]
pub(crate) struct Job {
    pub id: String,
    pub name: String,
    pub hash: String,
    pub pack: String,
    pub offset: u64,
    pub size: u64,
    // Keep the original save time even if the media worker comes back
    // days later and splits this file into many outgoing chunks.
    #[serde(rename = "queuedAt", default)]
    pub queued_at: Option<i64>,
}

pub(super) fn valid_pack(id: &str) -> bool {
    id.len() == 24 && id.bytes().all(|b| b.is_ascii_hexdigit())
}

// Carry only descriptors across the owner boundary. Keep normal batches
// bounded and take an active card's oldest version before unrelated files.
pub(crate) fn pending(db: &Connection, review: Vec<String>) -> Result<Value> {
    let count: usize = db.query_row("SELECT count(*) FROM orbit_media_jobs", [], |r| r.get(0))?;
    let mut jobs = Vec::new();
    if count > 0 {
        let mut focus = None;
        for name in priority::references(&review) {
            if db
                .prepare_cached("SELECT EXISTS(SELECT 1 FROM orbit_media_jobs WHERE name=?1)")?
                .query_row([&name], |r| r.get::<_, bool>(0))?
            {
                focus = Some(name);
                break;
            }
        }
        let mut stmt = db.prepare_cached(if focus.is_some() {
            "SELECT id,name,hash,size,pack,offset,queued_at FROM orbit_media_jobs WHERE name=?1 ORDER BY seq LIMIT ?2"
        } else {
            "SELECT id,name,hash,size,pack,offset,queued_at FROM orbit_media_jobs ORDER BY seq LIMIT ?2"
        })?;
        let mut rows = stmt.query(params![focus, LIMIT])?;
        let mut bytes = 0u64;
        while let Some(r) = rows.next()? {
            jobs.push(Job {
                id: r.get(0)?,
                name: r.get(1)?,
                hash: r.get(2)?,
                size: r.get(3)?,
                pack: r.get(4)?,
                offset: r.get(5)?,
                queued_at: r.get(6)?,
            });
            bytes = bytes.saturating_add(r.get::<_, u64>(3)?);
            if bytes >= BUDGET {
                break;
            }
        }
    }
    Ok(json!({"jobs":jobs, "pending":count}))
}

// Receipts name immutable jobs, so a late acknowledgement can never
// remove a newer edit of the same file.
pub(crate) fn finish(db: &Connection, ids: Vec<String>) -> Result<Value> {
    if ids.len() > LIMIT {
        return Err(InvalidQuery);
    }
    let tx = db.unchecked_transaction()?;
    let mut packs = BTreeSet::new();
    for id in ids {
        if let Some(pack) = tx
            .prepare_cached("DELETE FROM orbit_media_jobs WHERE id=?1 RETURNING pack")?
            .query_row([id], |r| r.get::<_, String>(0))
            .optional()?
        {
            packs.insert(pack);
        }
    }
    tx.commit()?;
    // Delete only after the last descriptor in a pack is retired. A
    // priority upload can take a file from the middle of a large import.
    let private = Path::new(db.path().ok_or(InvalidQuery)?).with_file_name("orbit-media");
    for pack in packs {
        if valid_pack(&pack)
            && !db
                .prepare_cached("SELECT EXISTS(SELECT 1 FROM orbit_media_jobs WHERE pack=?1)")?
                .query_row([&pack], |r| r.get::<_, bool>(0))?
            && private.symlink_metadata().is_ok_and(|m| m.is_dir())
        {
            let _ = fs::remove_file(private.join(format!("save-{pack}.pack")));
        }
    }
    Ok(json!({}))
}
