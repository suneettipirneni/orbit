//! An install intent is a durable reminder to make a verified file visible.
//! SQLite and the filesystem can finish in either app session. Compare the
//! actual bytes before deciding which step is still needed.
//!
//! ```text
//! disk matches target       finish database bookkeeping
//! disk matches last scan    safe to install after checking again
//! disk matches neither      save the intervening local edit first
//! ```
//!
//! This lets a restart after a rename finish the old job without turning
//! the newly downloaded image into a fresh upload.

use super::{capture, state::Store, valid_name, Result};
use rusqlite::params;
use std::fs;

pub fn recover(store: &Store) -> Result<Vec<String>> {
    let mut changed = vec![];
    // Keep outstanding local edits visible until their last echo. No remote
    // payload is ever writable via a card's working media path.
    let jobs = store
        .db
        .prepare(
            "SELECT name,hash,local FROM install JOIN files USING(name)
         WHERE NOT EXISTS(SELECT 1 FROM outbox WHERE outbox.name=files.name)",
        )?
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    // The cursor already covers these files. Each name has its own
    // verified bytes and install intent, so one blocked path need not
    // hold up the rest. A successful commit removes only its own intent.
    //
    //   audio blocked + picture ready -> report picture, retry audio
    //   audio still blocked           -> return error for backoff
    let mut failure = None;
    for (name, hash, local) in jobs {
        match publish(store, &name, &hash, &local) {
            Ok(true) => changed.push(format!("media:{name}")),
            Ok(false) => {}
            Err(error) => failure = Some(error),
        }
    }
    if changed.is_empty() {
        if let Some(error) = failure {
            return Err(error);
        }
    }
    Ok(changed)
}

fn publish(store: &Store, name: &str, hash: &str, local: &str) -> Result<bool> {
    if !valid_name(name) || (!hash.is_empty() && !super::crypto::valid_digest(hash)) {
        return Err("Invalid media filename.".into());
    }
    let live = store.media.join(name);
    let before = capture::stamp(&store.media.metadata()?);
    let (actual, _) = capture::inspect(&live)?;
    if actual != hash {
        if actual != local {
            // A local edit won the race against the last scan. Queue it
            // before publishing anything into the working directory.
            capture::record(store, name)?;
            return Ok(false);
        }
        let staged = if hash.is_empty() {
            None
        } else {
            Some(super::archive::verified_stage(
                &store.private.join(hash),
                &store.private,
                hash,
            )?)
        };
        // Save the previous file before swapping. This also retains
        // deleted seed content, which was never sent over the media log.
        if !actual.is_empty() {
            super::archive::retain(store, name, &actual)?;
        }
        if capture::inspect(&live)?.0 != actual {
            return Err("Media changed during install.".into());
        }
        match staged {
            None => fs::remove_file(&live)?,
            Some(file) if actual.is_empty() => {
                // An editor may have added this file since the last check.
                file.persist_noclobber(&live)?;
            }
            Some(file) => {
                file.persist(&live)?;
            }
        }
    }
    // A crash can leave the rename on disk while SQLite still records
    // the old file. Finish that notification too. A receipt for our
    // own unchanged upload already has both values at the target.
    let changed = actual != hash || local != hash;
    let tx = store.db.unchecked_transaction()?;
    tx.execute(
        "UPDATE files SET local=?2,stamp=NULL WHERE name=?1",
        params![name, hash],
    )?;
    if actual.is_empty() && !hash.is_empty() {
        // Avoid rescanning the whole collection after each initial file.
        // Keep the timestamp of the last full pass so missed events and
        // edits racing the publish are reconciled on the next pass.
        tx.execute(
            "UPDATE scans SET stamp=?2 WHERE stamp=?1 AND checked=unixepoch()",
            params![before, capture::stamp(&store.media.metadata()?)],
        )?;
    }
    tx.execute("DELETE FROM install WHERE name=?1", [name])?;
    tx.commit()?;
    Ok(changed)
}
