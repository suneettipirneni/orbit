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
use std::fs::{self, File};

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
    for (name, hash, local) in jobs {
        if !valid_name(&name) || (!hash.is_empty() && !super::crypto::valid_digest(&hash)) {
            return Err("Invalid media filename.".into());
        }
        let live = store.media.join(&name);
        let before = capture::stamp(&store.media.metadata()?);
        let (actual, _) = capture::inspect(&live)?;
        if actual != hash {
            if actual != local {
                // A local edit won the race against the last scan. Queue it
                // before publishing anything into the working directory.
                capture::record(store, &name)?;
                continue;
            }
            let staged = store.private.join("publish.tmp");
            if !hash.is_empty() {
                fs::copy(store.private.join(&hash), &staged)?;
                let mut file = File::open(&staged)?;
                if capture::hash(&mut file)? != hash {
                    return Err("Damaged media object.".into());
                }
                file.sync_all()?;
            }
            // Save the previous file before swapping. This also retains
            // deleted seed content, which was never sent over the media log.
            if !actual.is_empty() {
                let backup = store.private.join(&actual);
                if !backup.try_exists()? {
                    let temp = store.private.join("backup.tmp");
                    fs::copy(&live, &temp)?;
                    let mut file = File::open(&temp)?;
                    if capture::hash(&mut file)? != actual {
                        return Err("Media changed during install.".into());
                    }
                    file.sync_all()?;
                    fs::rename(temp, backup)?;
                }
            }
            if capture::inspect(&live)?.0 != actual {
                return Err("Media changed during install.".into());
            }
            if hash.is_empty() {
                fs::remove_file(&live)?;
            } else if actual.is_empty() {
                // Publish new files without overwriting a simultaneous add.
                fs::hard_link(&staged, &live)?;
                fs::remove_file(staged)?;
            } else {
                fs::rename(staged, &live)?;
            }
            changed.push(format!("media:{name}"));
        }
        // If the app died after the filesystem operation, actual == hash
        // on retry. Advance metadata without generating a new local edit.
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
    }
    Ok(changed)
}
