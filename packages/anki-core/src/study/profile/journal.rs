//! Keep the renderer's three entry points separate. A staged recovery
//! grants access to replay only, never to conflict resolution or setup.
use super::*;

fn input(payload: &str) -> Result<Value, String> {
    serde_json::from_str(payload).map_err(|_| error("Invalid journal request."))
}

pub(super) fn replay(db: &Backend, payload: &str) -> Result<String, String> {
    let request = input(payload)?;
    match request["action"].as_str() {
        // The group dispatcher enforces the 1..=16 limit before writing.
        Some("beginApply" | "continueApply" | "applyGroup") => {
            invoke_json(db, "OrbitSync", &request.to_string())
        }
        _ => Err(error("Invalid replay request.")),
    }
}

pub(super) fn journal(db: &Backend, payload: &str, paired: bool) -> Result<String, String> {
    let mut request = input(payload)?;
    match request["action"].as_str() {
        Some("uploadStatus") if !paired => return Ok("null".into()),
        Some("uploadStatus" | "resolveConflict") => {}
        Some("inspectConflicts") => {
            if let Some(card) = request.get_mut("cardId") {
                // JS transports 64-bit card IDs as decimal strings.
                let id = card
                    .as_str()
                    .and_then(|s| s.parse::<i64>().ok())
                    .filter(|id| *id > 0)
                    .ok_or_else(|| error("Invalid review card."))?;
                *card = json!(id);
            }
        }
        _ => return Err(error("Unsupported journal request.")),
    }
    if !paired {
        return Err(error("No paired collection."));
    }
    invoke_json(db, "OrbitSync", &request.to_string())
}

pub(super) fn media(
    payload: &str,
    folder: &Path,
    key: Option<String>,
    review: Vec<String>,
) -> Result<String, String> {
    let mut request = input(payload)?;
    match request["action"].as_str() {
        Some("conflictPage") if key.is_none() => return Ok("null".into()),
        Some("apply" | "conflictPage" | "recoverConflict") => {}
        Some("preview") => request["review"] = json!(review),
        _ => return Err(error("Unsupported attachment request.")),
    }
    request["key"] = json!(key.ok_or_else(|| error("Reopen the paired collection."))?);
    request["directory"] = json!(folder.join("collection.media"));
    crate::media::invoke(&request.to_string()).map_err(error)
}
