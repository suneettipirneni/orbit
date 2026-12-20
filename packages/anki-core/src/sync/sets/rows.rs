//! A rename and a deletion can race while two devices are offline. The
//! deletion hides the set by recording when it was removed. Applying a later
//! rename should update the title while keeping that deletion time intact.
//! Reject a combined change to both fields so a rename cannot silently
//! restore the set. Explicit restoration has its own edit.

use super::{valid_card, valid_id, valid_title};
use crate::sync::rows::Change;
use rusqlite::{Error::InvalidQuery, Result};
use serde_json::Value;

pub(in crate::sync) fn validate(change: &Change) -> Result<()> {
    let (old, new) = (&change.before, &change.after);
    if !change.key[0].as_str().is_some_and(valid_id) || old == new {
        return Err(InvalidQuery);
    }
    if change.table == "orbit_set_cards" {
        let guid = change.key[1].as_str().ok_or(InvalidQuery)?;
        let ord = change.key[2].as_u64().ok_or(InvalidQuery)?;
        let membership = if old.is_null() { new } else { old };
        if !valid_card(guid, ord)
            || old.is_null() == new.is_null()
            || membership[3].as_i64() != Some(1)
        {
            return Err(InvalidQuery);
        }
    } else {
        for row in [old, new] {
            if !row.is_null()
                && (!row[1].as_str().is_some_and(valid_title)
                    || !row[2].as_i64().is_some_and(|v| v >= 0))
            {
                return Err(InvalidQuery);
            }
        }
        // Deletion is a reversible visibility change. Only creation writes
        // both properties. Never allow a rename to remove a tombstone.
        if new.is_null()
            || (old.is_null() && new[2] != 0)
            || (!old.is_null() && old[1] != new[1] && old[2] != new[2])
        {
            return Err(InvalidQuery);
        }
    }
    Ok(())
}

// Server order applies only the submitted property. A membership delta
// is a list of explicit inserts/removals, never a replacement snapshot.
pub(in crate::sync) fn merge(change: &Change, current: &Value) -> Option<Value> {
    if change.table == "orbit_set_cards" || change.before.is_null() {
        return Some(change.after.clone());
    }
    let mut result = current.clone();
    if !result.is_array() {
        return None;
    }
    let field = if change.before[1] != change.after[1] {
        1
    } else {
        2
    };
    result[field] = change.after[field].clone();
    Some(result)
}
