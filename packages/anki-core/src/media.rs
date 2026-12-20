//! Media is a separate log. Both Node's async worker and the iOS media
//! actor call these operations off the collection queue. No Anki lock is
//! needed for scanning, encrypting, or installing an attachment.
//!
//! A note contains a reference such as "cat.jpg". The file itself can
//! be much larger than the note. Two independent queues let the note
//! arrive first and let the user keep reviewing while the file catches up.
//!
//! ```text
//! collection save -> saved file + job -> media worker -> sealed pieces
//! peer receives pieces -> private staging -> install -> refresh face
//! ```
//!
//! A successful collection sync cannot tell us whether the picture is ready.
//! Only the media worker knows that all its pieces arrived and the file is
//! visible to the renderer. It reports the exact filenames that changed.

pub(crate) mod archive;
mod capture;
pub(crate) mod crypto;
pub(crate) mod css;
mod handoff;
mod history;
mod install;
pub(crate) mod jobs;
mod journal;
mod preview;
mod priority;
mod receive;
mod recovery;
mod repair;
mod retired_packs;
mod retirement;
mod seed;
pub(crate) mod seed_chunk;
mod seed_queue;
pub(crate) mod snapshot;
mod staging;
mod state;

use crypto::Packet;
use serde::Deserialize;
use serde_json::{json, Value};
use state::Store;
use std::{fs, path::PathBuf};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

#[derive(Deserialize)]
struct Request {
    directory: PathBuf,
    key: String,
    #[serde(flatten)]
    operation: Operation,
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
enum Operation {
    Pending,
    RecoverConflict {
        cursor: i64,
        digest: String,
        name: String,
    },
    ExportConflict {
        cursor: i64,
        digest: String,
        cache: PathBuf,
    },
    ConflictPage {
        before: Option<i64>,
        name: Option<String>,
    },
    PlanJobs {
        review: Vec<String>,
        batch: String,
    },
    Stage {
        jobs: Vec<jobs::Job>,
    },
    Plan {
        review: Vec<String>,
        #[serde(default, rename = "deferScan")]
        defer_scan: bool,
    },
    Preview {
        review: Vec<String>,
        entries: Vec<preview::Entry>,
        head: i64,
        checkpoint: Option<String>,
    },
    Apply {
        cursor: i64,
        packet: Packet,
    },
    SeedChunk {
        id: String,
        secret: String,
    },
    SeedFailed {
        id: String,
    },
    Status {
        #[serde(default)]
        saved: u64,
    },
}

fn run(req: Request) -> Result<Value> {
    let store = Store::open(req.directory, &req.key)?;
    // Retry interrupted cleanup before a network wait, including offline.
    if matches!(
        req.operation,
        Operation::Pending | Operation::Plan { .. } | Operation::PlanJobs { .. }
    ) {
        seed::retry_cleanup(&store);
    }
    match req.operation {
        Operation::RecoverConflict {
            cursor,
            digest,
            name,
        } => recovery::recover(&store, cursor, &digest, &name),
        Operation::ExportConflict {
            cursor,
            digest,
            cache,
        } => history::export(&store, cursor, &digest, &cache),
        Operation::ConflictPage { before, name } => history::page(&store, before, name.as_deref()),
        Operation::Stage { jobs } => handoff::stage(&store, jobs),
        Operation::Pending => {
            // Unlike Plan, this direct read has no subscriber to request
            // the next step. Surface any remaining disk error before a
            // scan can mistake an unfinished install for a local edit.
            while !install::recover(&store)?.is_empty() {}
            capture::scan(&store, false)?;
            store.pending(None)
        }
        Operation::Plan { review, defer_scan } => plan(&store, &req.key, review, defer_scan),
        Operation::PlanJobs { review, batch } => {
            // Only sealed receipts can retire jobs on the collection owner.
            // If a later scan fails, the same IDs can safely be staged again.
            #[derive(Deserialize)]
            struct Batch {
                jobs: Vec<jobs::Job>,
                pending: usize,
            }
            let Batch { jobs, pending } =
                serde_json::from_str(&batch).map_err(|_| "Invalid attachment batch.")?;
            let count = jobs.len();
            let ids = if jobs.is_empty() {
                json!([])
            } else {
                handoff::stage(&store, jobs)?["ids"].take()
            };
            let next = plan(&store, &req.key, review, pending > count)?;
            Ok(json!({"ids":ids,"plan":next.to_string()}))
        }
        Operation::Preview {
            review,
            entries,
            head,
            checkpoint,
        } => {
            preview::stage(&store, review, entries, head, checkpoint.as_deref())?;
            Ok(json!({"changed":install::recover(&store)?}))
        }
        Operation::Apply { cursor, packet } => {
            if let receive::Outcome::InvalidPacket = receive::apply(&store, cursor, packet)? {
                return Ok(json!({"invalidPacket":true}));
            }
            let changed = install::recover(&store)?;
            Ok(json!({"changed":changed}))
        }
        Operation::SeedChunk { id, secret } => {
            let outcome = seed::complete(&store, &id, &secret);
            let _ = fs::remove_file(store.private.join("seed.chunk"));
            let history = outcome?;
            let mut changed = install::recover(&store)?;
            changed.extend(history);
            Ok(json!({"changed":changed}))
        }
        Operation::SeedFailed { id } => {
            seed::failed(&store, &id)?;
            Ok(json!({}))
        }
        Operation::Status { saved } => {
            let mut state = store.status()?;
            let count = state["pending"]
                .as_u64()
                .and_then(|n| n.checked_add(saved))
                .ok_or("Invalid attachment count.")?;
            state["pending"] = json!(count);
            Ok(state)
        }
    }
}

fn plan(store: &Store, key: &str, review: Vec<String>, defer_scan: bool) -> Result<Value> {
    // A previous step may have saved the encrypted change and its
    // cursor, then failed to move the file into the live folder.
    //
    //   saved receipt -> retry install -> notify the card
    //   next step     -> plan uploads  -> contact the relay
    //
    // Return before scanning or polling. Either can fail, and the
    // relay has no reason to send an already recorded change again.
    let installed = install::recover(store)?;
    if !installed.is_empty() {
        return Ok(json!({ "installed": installed }));
    }
    priority::plan(store, key, review, defer_scan)
}

pub fn invoke(input: &str) -> std::result::Result<String, String> {
    // Never include request JSON, credentials or local filenames in RPC errors.
    let req = serde_json::from_str(input).map_err(|_| "Invalid Orbit media request.".to_owned())?;
    run(req)
        .map(|v| v.to_string())
        .map_err(|e| format!("Orbit media: {e}"))
}

fn directory(path: &std::path::Path) -> Result<()> {
    fs::create_dir_all(path)?;
    if !path.symlink_metadata()?.is_dir() {
        return Err("Invalid media folder.".into());
    }
    Ok(())
}

fn valid_name(name: &str) -> bool {
    !name.is_empty() && !name.starts_with('.') && !name.contains(['/', '\\', ':', '\0'])
}
