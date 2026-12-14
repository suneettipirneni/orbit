//! Media is a separate log. Both Node's async worker and the iOS media
//! actor call these operations off the collection queue. No Anki lock is
//! needed for scanning, encrypting, or installing an attachment.
mod capture;
mod crypto;
mod install;
mod preview;
mod priority;
mod receive;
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
    Plan {
        review: Vec<String>,
    },
    Preview {
        review: Vec<String>,
        entries: Vec<preview::Entry>,
        head: i64,
    },
    Apply {
        cursor: i64,
        packet: Packet,
    },
    Status,
}

fn run(req: Request) -> Result<Value> {
    let store = Store::open(req.directory, &req.key)?;
    match req.operation {
        Operation::Pending => {
            install::recover(&store)?;
            capture::scan(&store, false)?;
            store.pending(None)
        }
        Operation::Plan { review } => {
            install::recover(&store)?;
            priority::plan(&store, &req.key, review)
        }
        Operation::Preview {
            review,
            entries,
            head,
        } => {
            preview::stage(&store, review, entries, head)?;
            Ok(json!({"changed":install::recover(&store)?}))
        }
        Operation::Apply { cursor, packet } => {
            receive::apply(&store, cursor, packet)?;
            let changed = install::recover(&store)?;
            Ok(json!({"changed":changed}))
        }
        Operation::Status => store.status(),
    }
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
