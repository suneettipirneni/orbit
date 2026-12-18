//! Check both durable histories before consuming a rotation invitation.
//! Capture them again immediately before the atomic profile swap.
use super::*;
use crate::media::crypto::valid_digest;

fn receipt(page: &Value, state: &Value) -> Result<Value, String> {
    let cursor = page["cursor"]
        .as_u64()
        .ok_or_else(|| error("Missing cursor."))?;
    let checkpoint = text(&page["checkpoint"])?;
    if !valid_digest(checkpoint)
        || state["cursor"] != cursor
        || state["pending"] != 0
        || state["conflicts"] != 0
    {
        return Err(error(
            "Sync pending changes and resolve conflicts before switching keys.",
        ));
    }
    Ok(json!({"cursor":cursor,"checkpoint":checkpoint}))
}

pub(super) fn history(db: &Backend, folder: &Path, key: String) -> Result<Value, String> {
    check_journal(folder)?;
    if db.command("OrbitSync", json!({"action":"mediaJobCount"}))?["pending"] != 0 {
        return Err(error("Finish saving attachments before switching keys."));
    }
    let collection = receipt(
        &db.command("OrbitSync", json!({"action":"pending","limit":1}))?,
        &db.command("OrbitSync", json!({"action":"status"}))?,
    )?;
    let media = |action: &str| {
        db.command(
            "OrbitMedia",
            json!({"action":action,"directory":folder.join("collection.media"),"key":key}),
        )
    };
    // Pending scans local changes even if the idle worker hasn't run yet.
    let pending = media("pending")?;
    let status = media("status")?;
    if status["receiving"] != 0 || !status["seedRemaining"].is_null() {
        return Err(error(
            "Finish downloading attachments before switching keys.",
        ));
    }
    let media = receipt(&pending, &status)?;
    let paused = files::pause(folder, None).map_err(error)?;
    Ok(json!({"paused":paused,"key":key,"collection":collection,"media":media}))
}
