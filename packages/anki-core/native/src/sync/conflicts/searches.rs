//! Restore a saved query or both sides of a rename against the values
//! shown to the user. The server also checks each affected name's version.
use super::{live, Change, Preview};
use rusqlite::{Connection, Result};
use serde_json::json;

pub(super) fn preview(db: &Connection, changes: &[Change]) -> Result<Preview> {
    let mut fields = vec![];
    let mut edits = vec![];
    for change in changes {
        let current = live(db, change)?;
        fields.push(json!({
            "name":change.key[1],"base":change.before[2],
            "current":current[2],"retained":change.after[2]
        }));
        if change.after != current {
            edits.push(Change {
                table: change.table.clone(),
                key: change.key.clone(),
                before: current,
                after: change.after.clone(),
            });
        }
    }
    Ok(Preview {
        view: json!({"kind":"search","fields":fields}),
        edits,
    })
}
