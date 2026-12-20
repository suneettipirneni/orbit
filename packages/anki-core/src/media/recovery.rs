//! Recover one saved version for an iOS note draft. The editor supplies
//! the displayed name and log position. Only the journal knows which
//! object belongs to that selection or where a new file can be placed.
//!
//!   archive -> verified temporary file -> new working name -> draft
//!                        |                      |
//!                 discard on error          never overwrite
//!
//! Saving the draft later uses ordinary note capture and its media jobs.
//! Discarding it may leave an unused copy but cannot redirect other notes.

use super::{archive, capture, history, state::Store, Result};
use serde_json::{json, Value};
use std::io::ErrorKind;

pub(super) fn recover(store: &Store, cursor: i64, digest: &str, original: &str) -> Result<Value> {
    if history::recorded_name(store, cursor, digest)? != original {
        return Err("Reopen the saved version for this attachment.".into());
    }
    // Match the desktop writer. A safe ASCII name works in quoted HTML,
    // unquoted attributes and sound tags. A recovered file can itself
    // have been replaced, so never reuse the original working path.
    let ext = original
        .rsplit_once('.')
        .map(|(_, ext)| ext)
        .filter(|ext| {
            (1..=10).contains(&ext.len()) && ext.bytes().all(|b| b.is_ascii_alphanumeric())
        })
        .unwrap_or("bin")
        .to_ascii_lowercase();
    let stem = format!("recovered-{cursor}-");
    let prefix = if original.to_ascii_lowercase().starts_with(&stem) {
        "copy-"
    } else {
        ""
    };
    let name = format!("{prefix}{stem}{}.{ext}", &digest[..32]);
    let target = store.media.join(&name);
    let stage = archive::verified_stage(&store.private.join(digest), &store.private, digest)?;
    match stage.persist_noclobber(&target) {
        Ok(_) => {}
        Err(error) if error.error.kind() == ErrorKind::AlreadyExists => {
            if capture::inspect(&target)?.0 != digest {
                return Err("A different file already uses this name.".into());
            }
        }
        Err(error) => return Err(error.into()),
    }
    Ok(json!({"name":name}))
}
