//! A speculative read is strictly additive. It can fill a missing file but
//! cannot replace local bytes, acknowledge a packet or advance either log.
//!
//! Suppose a card needs audio at position 900 while replay has reached
//! only 300. A preview can make that missing clip available now. It cannot
//! tell us what happened to every other file from 301 through 899. Keep
//! the checkpoint at 300 and let the ordered stream handle any later
//! replacement, deletion or conflict as usual.

use super::{
    crypto::{self, Packet},
    priority,
    state::Store,
    Result,
};
use rusqlite::{params, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};
use std::io::Write;
use tempfile::NamedTempFile;

#[derive(Deserialize)]
pub struct Entry {
    cursor: i64,
    #[serde(flatten)]
    packet: Packet,
}

// A receipt is the server's promise that a certain list of changes
// exists. It is a second check on the next request, never an instruction
// to jump over files. Consider a restart just after showing a preview.
//
//   saved locally          previewed clip       server head at download
//      300 ------------------- 900 ----------------- 950
//       |                                             |
//   pull from 301                         check history through 950
//
// Checking 300 alone would miss a backup restore that removed the clip
// at 900. One receipt for the latest head also covers earlier previews.
// The server verifies it before accepting uploads or returning new rows.
pub(super) fn attach_receipt(store: &Store, page: &mut Value) -> Result<()> {
    if let Some(receipt) = store
        .db
        .query_row("SELECT cursor,digest FROM preview_receipt", [], |row| {
            Ok(json!({"cursor":row.get::<_, i64>(0)?, "checkpoint":row.get::<_, String>(1)?}))
        })
        .optional()?
    {
        page["receipt"] = receipt;
    }
    Ok(())
}

pub fn stage(
    store: &Store,
    review: Vec<String>,
    entries: Vec<Entry>,
    head: i64,
    checkpoint: Option<&str>,
) -> Result<()> {
    if entries.is_empty() || entries.len() > 8 {
        return Err("Invalid media preview.".into());
    }
    let through = entries.last().unwrap().cursor;
    if through <= store.cursor()? {
        return Ok(());
    }
    let mut cursor = 0;
    let mut content = Vec::new();
    let mut first: Option<crypto::Header> = None;
    for entry in entries {
        if entry.cursor <= cursor || entry.cursor > head {
            return Err("Invalid preview order.".into());
        }
        cursor = entry.cursor;
        let (header, data) = crypto::open(&store.key, &entry.packet)?;
        if header.offset != content.len() as u64 || (header.size == 0 && first.is_some()) {
            return Err("Invalid preview offset.".into());
        }
        if let Some(start) = &first {
            if start.name != header.name
                || start.transfer != header.transfer
                || start.hash != header.hash
                || start.base != header.base
                || start.size != header.size
            {
                return Err("Mixed media preview.".into());
            }
        } else {
            if !priority::references(&review).contains(&header.name) {
                return Err("Unrequested media preview.".into());
            }
            first = Some(header);
        }
        content.extend_from_slice(&data);
    }
    let h = first.ok_or("Missing preview.")?;
    if h.hash.is_empty() {
        return Ok(());
    }
    if content.len() as u64 != h.size || crypto::digest(&content) != h.hash {
        return Err("Incomplete media preview.".into());
    }
    let tx = store.db.unchecked_transaction()?;
    // A missing file with a nonempty local digest may be an unscanned
    // deletion. Leave that path and all queued edits to ordered replay.
    if store.media.join(&h.name).symlink_metadata().is_ok()
        || store.has_pending(&h.name)?
        || tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM files WHERE name=?1 AND local!='')
            OR EXISTS(SELECT 1 FROM install WHERE name=?1)",
            [&h.name],
            |row| row.get::<_, bool>(0),
        )?
    {
        return Ok(());
    }
    // Commit the receipt with the install intent. A crash cannot leave a
    // visible preview whose source will go unchecked on the next request.
    let digest = checkpoint
        .filter(|value| crypto::valid_digest(value))
        .ok_or("Missing preview checkpoint.")?;
    tx.execute(
        "INSERT OR REPLACE INTO preview_receipt VALUES(1,?1,?2)",
        params![head, digest],
    )?;
    super::seed::discard(store, &h.name)?;
    // A restored scratch name can still point to a saved recording.
    // Write a fresh file and publish it only after all bytes are durable.
    let mut staging = NamedTempFile::new_in(&store.private)?;
    staging.write_all(&content)?;
    staging.as_file().sync_all()?;
    staging.persist(store.private.join(&h.hash))?;
    // Reuse normal crash-safe install. The verified hash becomes the
    // working copy, while confirmed still describes the ordered prefix.
    tx.execute(
        "INSERT OR IGNORE INTO files VALUES(?1,'',NULL,'')",
        [&h.name],
    )?;
    tx.execute(
        "INSERT OR REPLACE INTO previews VALUES(?1,?2)",
        params![h.name, through],
    )?;
    tx.execute("INSERT INTO install VALUES(?1,?2)", params![h.name, h.hash])?;
    tx.commit()?;
    Ok(())
}
