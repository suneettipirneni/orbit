//! The desktop "keep as" option saves the full imported list, even
//! when the user schedules only a subset. Pass the two selections
//! separately. A phone or an unpaired profile can omit the set.
//!
//! A create followed by a delete is visible in Recently Deleted. To
//! leave no trace of a failed patch, run the create inside the card
//! savepoint and let the scheduler seal the combined change once.

use super::{edits, Edit, SavedSet};
use crate::Backend;
use serde::Deserialize;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Patch {
    suspend: Vec<i64>,
    restore: Vec<i64>,
    set: Option<SavedSet>,
}

pub(crate) fn apply_study_patch(backend: &Backend, json: &str) -> Result<String, String> {
    let patch: Patch = serde_json::from_str(json).map_err(|e| e.to_string())?;
    let step = backend.orbit_study_patch(patch.suspend, patch.restore, |db| {
        if let Some(set) = patch.set {
            edits::write(db, Edit::Create { set })?;
        }
        Ok(())
    })?;
    Ok(serde_json::json!({ "step": step }).to_string())
}
