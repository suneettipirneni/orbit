//! Trusted host operations only. Never expose OrbitProfile to a renderer.
//! Check the original files before Anki can create empty replacements.
mod enrollment;
mod files;
mod install;
pub(crate) use install::Install;
mod journal;
mod objects;
mod packages;
mod rotation;
mod snapshot;
use super::*;
use std::{
    fs,
    io::ErrorKind,
    path::{Path, PathBuf},
};

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
enum Command {
    Installation {
        #[serde(flatten)]
        step: install::Step,
    },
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
        #[serde(default)]
        observe: bool,
    },
    Pause {
        folder: PathBuf,
        value: Option<bool>,
    },
    Replay {
        payload: String,
    },
    Journal {
        payload: String,
        paired: bool,
    },
    MediaJournal {
        payload: String,
        folder: PathBuf,
        key: Option<String>,
        review: Vec<String>,
    },
    Widget {
        today: i64,
        cutoff: i64,
        boundaries: Vec<i64>,
    },
    Study {
        input: Value,
        paired: bool,
    },
    ImportDeck {
        file: PathBuf,
        scheduling: bool,
    },
    ExportDeck {
        directory: PathBuf,
        id: String,
    },
    Enroll {
        folder: PathBuf,
        stage: PathBuf,
        url: String,
        client: String,
    },
    PairingMaterial {
        owner: enrollment::Owner,
        renew: bool,
    },
    PlanSnapshot {
        download: snapshot::Download,
        #[serde(rename = "linkOnly")]
        link_only: bool,
    },
    RestoreSnapshot {
        download: snapshot::Download,
        stage: PathBuf,
    },
    RotationHistory {
        folder: PathBuf,
        key: String,
    },
    MediaReady {
        folder: PathBuf,
        names: Vec<String>,
    },
    WriteSeed {
        directory: PathBuf,
        secret: String,
        source: objects::Source,
    },
    Verify {
        confirmed: Option<Receipt>,
    },
}
#[derive(Deserialize, Serialize)]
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
    match serde_json::from_str(input).map_err(|_| error("Invalid profile request."))? {
        Installation { step } => return install::run(db, step),
        Pause { folder, value } => {
            return Ok(json!({"paused":files::pause(&folder, value).map_err(error)?}).to_string())
        }
        Replay { payload } => return journal::replay(db, &payload),
        Journal { payload, paired } => return journal::journal(db, &payload, paired),
        MediaJournal {
            payload,
            folder,
            key,
            review,
        } => return journal::media(&payload, &folder, key, review),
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
            observe,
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
            db.command(
                "OpenCollection",
                json!({
                    "collectionPath": database, "mediaFolderPath": media,
                    "mediaDbPath": folder.join("collection.media.db2")
                }),
            )?;
            let status = db.command("OrbitSync", json!({"action":"inspectReplica"}))?;
            match (&key, status["state"].as_str()) {
                (None, Some("local")) => {},
                (Some(key), Some("paired")) => {
                    db.command("OrbitSync", json!({"action":"enable","key":key}))?;
                }
                (None, _) => return Err(error("Restore the original Orbit Sync keys for this collection.")),
                _ => return Err(error("This database is missing its Orbit Sync history. Restore the original paired collection."))
            }
            if observe {
                db.command(
                    "OrbitStudyStorage",
                    json!({"folder":folder, "paired":key.is_some()}),
                )?;
                db.command("OrbitSync", json!({"action":"observeTables", "rows":true}))?;
            }
        }
        Widget {
            today,
            cutoff,
            boundaries,
        } => return Ok(effects::widget(db, today, cutoff, boundaries)?.to_string()),
        Study { input, paired } => return effects::run(db, input, paired),
        ImportDeck { file, scheduling } => {
            return Ok(packages::import(db, file, scheduling)?.to_string())
        }
        ExportDeck { directory, id } => return Ok(packages::export(db, directory, id)?.to_string()),
        Enroll {
            folder,
            stage,
            url,
            client,
        } => {
            return enroll(db, &folder, &stage, url, &client).map(|v| v.to_string());
        }
        PairingMaterial { owner, renew } => {
            return Ok(owner.material(renew).map_err(error)?.to_string())
        }
        PlanSnapshot {
            download,
            link_only,
        } => return Ok(download.run(None, link_only).map_err(error)?.to_string()),
        RestoreSnapshot { download, stage } => {
            if let Some(source) = download.source() {
                check_journal(source)?;
            }
            return Ok(download.run(Some(stage), false).map_err(error)?.to_string());
        }
        RotationHistory { folder, key } => {
            return Ok(rotation::history(db, &folder, key)?.to_string())
        }
        MediaReady { folder, names } => {
            return Ok(json!({"ready":files::ready(&folder,&names)}).to_string())
        }
        WriteSeed {
            directory,
            secret,
            source,
        } => {
            return Ok(objects::write(&directory, &secret, source)
                .map_err(error)?
                .to_string())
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

// Snapshot the open database including committed WAL pages. Only the
// independent copy gets a new encrypted outbox.
fn enroll(
    db: &Backend,
    folder: &Path,
    stage: &Path,
    url: String,
    client: &str,
) -> Result<Value, String> {
    use crate::{init_backend, BackendInit, Message};
    if db.command("OrbitSync", json!({"action":"inspectReplica"}))?["state"] != "local" {
        return Err(error("Already paired."));
    }
    let profile = stage.join("profile");
    let objects = stage.join("objects");
    for dir in [stage, &profile, &objects] {
        fs::create_dir(dir).map_err(error)?;
    }
    db.select("VACUUM INTO ?", json!([profile.join("collection.anki2")]))?;
    for name in ["collection.media", "study-sets.json"] {
        let source = folder.join(name);
        if metadata(&source)?.is_some() {
            files::copy(&source, &profile.join(name)).map_err(error)?;
        }
    }
    let key = enrollment::token().map_err(error)?;
    let input = BackendInit {
        preferred_langs: vec!["en-US".into()],
        ..Default::default()
    };
    let copy = Backend::new(init_backend(&input.encode_to_vec()).map_err(error)?);
    copy.command(
        "OrbitProfile",
        json!({"action":"open","folder":profile,"required":false}),
    )?;
    copy.command("OrbitSync", json!({"action":"enable","key":key}))?;
    copy.command("CloseCollection", json!({}))?;
    let mut result = enrollment::publish(&profile, &objects, key, url, client).map_err(error)?;
    let account = identifier()?;
    files::write_new(&profile.join("orbit-account"), account.as_bytes()).map_err(error)?;
    result["account"] = json!(account);
    files::write_new(
        &stage.join("plan"),
        &serde_json::to_vec(&result["plan"]).map_err(error)?,
    )
    .map_err(error)?;
    Ok(result)
}
