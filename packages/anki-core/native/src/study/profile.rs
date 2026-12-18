//! Trusted host operations only. Never expose OrbitProfile to a renderer.
//! Check the original files before Anki can create empty replacements.
use super::*;
use std::{
    fs,
    io::ErrorKind,
    path::{Path, PathBuf},
};

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
enum Command {
    CheckFiles {
        database: PathBuf,
        media: PathBuf,
        linked: bool,
    },
    CheckJournal {
        folder: PathBuf,
    },
    Open {
        folder: PathBuf,
        required: bool,
        key: Option<String>,
    },
    Snapshot {
        destination: PathBuf,
    },
    Verify {
        confirmed: Option<Receipt>,
    },
}
#[derive(Deserialize)]
struct Receipt {
    cursor: u64,
    checkpoint: String,
}

fn metadata(path: &Path) -> Result<Option<fs::Metadata>, String> {
    match path.symlink_metadata() {
        Ok(meta) => Ok(Some(meta)),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(error(e)),
    }
}
fn check_files(database: &Path, media: &Path, linked: bool) -> Result<(), String> {
    let folder = database
        .parent()
        .ok_or_else(|| error("Invalid collection path."))?;
    let journal = metadata(&folder.join("orbit-media"))?;
    if journal.is_none() && !linked {
        return Ok(());
    }
    if !metadata(database)?.is_some_and(|f| f.is_file() && f.len() > 0) {
        return Err(error("The paired database is missing or empty. Restore the original collection before studying."));
    }
    if let Some(journal) = journal {
        if !linked {
            return Err(error(
                "Restore this replica’s link (orbit-sync.json or Keychain) before opening.",
            ));
        }
        if !journal.is_dir() || !metadata(media)?.is_some_and(|f| f.is_dir()) {
            return Err(error("Restore the original collection.media folder and journal before opening this profile."));
        }
    }
    Ok(())
}
fn check_journal(folder: &Path) -> Result<(), String> {
    // A seed alone is enough before initialization. Afterwards it cannot
    // reconstruct a missing outbox, even when the folder looks intact.
    let journal = folder.join("orbit-media");
    if metadata(&journal)?.is_some_and(|m| m.is_dir()) {
        match metadata(&journal.join("state.sqlite"))? {
            Some(m) if m.is_file() && m.len() > 0 => return Ok(()),
            None if metadata(&journal.join("journal.initialized"))?.is_none()
                && metadata(&journal.join("seed.json"))?.is_some_and(|m| m.is_file()) =>
            {
                return Ok(())
            }
            _ => {}
        }
    }
    Err(error("Restore the original attachment journal first."))
}
pub(crate) fn invoke(db: &Backend, input: &str) -> Result<String, String> {
    use Command::*;
    match serde_json::from_str(input).map_err(error)? {
        CheckFiles {
            database,
            media,
            linked,
        } => check_files(&database, &media, linked)?,
        CheckJournal { folder } => check_journal(&folder)?,
        Open {
            folder,
            required,
            key,
        } => {
            if required && key.is_none() {
                return Err(error(
                    "Restore the paired profile and its original Orbit Sync keys before studying.",
                ));
            }
            let database = folder.join("collection.anki2");
            let media = folder.join("collection.media");
            check_files(&database, &media, key.is_some())?;
            fs::create_dir_all(&media).map_err(error)?;
            db.command("OpenCollection",json!({"collectionPath":database,"mediaFolderPath":media,"mediaDbPath":folder.join("collection.media.db2")}))?;
            let status = db.command("OrbitSync", json!({"action":"inspectReplica"}))?;
            match (key,status["state"].as_str()){
                (None,Some("local"))=>{},
                (Some(key),Some("paired"))=>{db.command("OrbitSync",json!({"action":"enable","key":key}))?;}
                (None,_)=>return Err(error("Restore the original Orbit Sync keys for this collection.")),
                _=>return Err(error("This database is missing its Orbit Sync history. Restore the original paired collection."))
            }
        }
        Snapshot { destination } => {
            // VACUUM INTO includes the committed WAL without mutating the original.
            db.select("VACUUM INTO ?", json!([destination]))?;
        }
        Verify { confirmed } => {
            let state = db.command("OrbitSync", json!({"action":"status"}))?;
            let cursor = confirmed.as_ref().map_or(0, |r| r.cursor);
            if state["cursor"] != cursor
                || state["pending"] != 0
                || (confirmed.is_none() && state["conflicts"] != 0)
                || db.select("PRAGMA quick_check", json!([]))? != [json!(["ok"])]
            {
                return Err(error(
                    "The snapshot is damaged or contains unconfirmed changes.",
                ));
            }
            if let Some(receipt) = confirmed {
                let page = db.command("OrbitSync", json!({"action":"pending","limit":1}))?;
                if page["cursor"] != cursor
                    || page["checkpoint"] != receipt.checkpoint
                    || page["packets"] != json!([])
                {
                    return Err(error(
                        "The snapshot receipt doesn’t match the downloaded collection.",
                    ));
                }
            }
        }
    }
    Ok("{}".into())
}
