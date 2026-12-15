//! New notes can arrive after their destination was deleted offline.
//! Retain the whole operation together and rebuild it locally on consent.
//! Only a bounded sample of a large import crosses the UI bridge.
//!
//! Suppose a phone added a note while the Mac deleted its deck. Recover
//! the note and its generated cards only into an existing destination.
//! Recreating the old deck would undo a separate decision. A sample helps
//! identify a large import, but the restore command must work from the full
//! saved operation, including every card outside that sample.

use super::{live, notes, Change, Preview};
use rusqlite::{Connection, OptionalExtension, Result};
use serde_json::{json, Value};

mod validation;

pub(super) fn preview(db: &Connection, changes: &[Change]) -> Result<Option<Preview>> {
    if changes.iter().any(|c| {
        !matches!(c.table.as_str(), "notes" | "cards" | "tags")
            || !c.before.is_null()
            || !c.after.is_array()
    }) {
        return Ok(None);
    }
    let notes: Vec<_> = changes.iter().filter(|c| c.table == "notes").collect();
    let cards = changes.iter().filter(|c| c.table == "cards").count();
    if notes.is_empty() || cards == 0 {
        return Ok(None);
    }

    let mut result = if let [note] = notes.as_slice() {
        notes::preview(db, note, &[])?
    } else {
        let sample: Vec<_> = notes.iter().take(3).map(|n| excerpt(&n.after)).collect();
        Preview {
            view: json!({"kind":"import","fields":[],"batch":{
                "notes":notes.len(), "cards":cards,"sample":sample
            }}),
            edits: vec![],
        }
    };
    let destination: Option<String> = db
        .query_row("SELECT name FROM decks WHERE id=1", [], |row| row.get(0))
        .optional()?;
    if let Some(name) = destination {
        if validation::can_restore(db, &notes, changes)? {
            result.view["restoreDeck"] = name.replace('\u{1f}', "::").into();
            result.edits = restore(db, changes)?;
        }
    }
    Ok(Some(result))
}

// Never render HTML or run note templates to preview an untrusted field.
// Trim by Unicode scalar so a cut through a multi-byte string is safe.
fn excerpt(note: &Value) -> String {
    let text = note[6]
        .as_str()
        .unwrap_or("")
        .split('\u{1f}')
        .next()
        .unwrap_or("");
    let mut chars = text.chars();
    let mut sample: String = chars.by_ref().take(96).collect();
    if chars.next().is_some() {
        sample.push('…')
    }
    sample
}

fn restore(db: &Connection, changes: &[Change]) -> Result<Vec<Change>> {
    let mut edits = Vec::with_capacity(changes.len());
    for change in changes {
        // A matching tag may already be registered with local preferences.
        if change.table == "tags" && !live(db, change)?.is_null() {
            continue;
        }
        let mut after = change.after.clone();
        if change.table == "cards" {
            after[2] = 1.into();
        }
        edits.push(Change {
            table: change.table.clone(),
            key: change.key.clone(),
            before: Value::Null,
            after,
        });
    }
    Ok(edits)
}
