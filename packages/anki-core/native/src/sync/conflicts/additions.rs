//! A new note can arrive after its destination was deleted offline.
//! Restore the whole addition only on explicit request. Never recreate
//! the missing deck or replace another card that now owns the same ID.
use super::{live, notes, Change, Preview};
use rusqlite::{params, Connection, OptionalExtension, Result};
use serde_json::Value;

pub(super) fn preview(db: &Connection, changes: &[Change]) -> Result<Option<Preview>> {
    let mut notes = changes.iter().filter(|c| c.table == "notes");
    let Some(note) = notes.next() else {
        return Ok(None);
    };
    if notes.next().is_some()
        || !changes.iter().any(|c| c.table == "cards")
        || changes.iter().any(|c| {
            !matches!(c.table.as_str(), "notes" | "cards" | "tags")
                || !c.before.is_null()
                || !c.after.is_array()
        })
    {
        return Ok(None);
    }
    let mut result = notes::preview(db, note)?;
    let destination: Option<String> = db
        .query_row("SELECT name FROM decks WHERE id=1", [], |row| row.get(0))
        .optional()?;
    if let Some(name) = destination {
        if let Some(edits) = restore(db, note, changes)? {
            result.view["restoreDeck"] = name.replace('\u{1f}', "::").into();
            result.edits = edits;
        }
    }
    Ok(Some(result))
}

fn restore(db: &Connection, note: &Change, changes: &[Change]) -> Result<Option<Vec<Change>>> {
    let Some(fields) = note.after[6].as_str() else {
        return Ok(None);
    };
    let mid = note.after[2].as_i64();
    // A later import or a schema change can invalidate the comparison
    // without touching the encrypted alternative itself.
    if !db
        .prepare_cached(
            "SELECT 1 FROM notetypes WHERE id=?1
         AND (SELECT count(*) FROM fields WHERE ntid=?1)=?2
         AND NOT EXISTS(SELECT 1 FROM notes WHERE guid=?3)
         AND NOT EXISTS(SELECT 1 FROM graves WHERE type=1 AND oid=?4)",
        )?
        .exists(params![
            mid,
            fields.split('\u{1f}').count(),
            note.after[1].as_str(),
            note.after[0].as_i64()
        ])?
    {
        return Ok(None);
    }
    let mut edits = Vec::new();
    for change in changes {
        if !live(db, change)?.is_null() {
            if change.table == "tags" {
                continue;
            }
            return Ok(None);
        }
        let mut after = change.after.clone();
        if change.table == "cards" {
            if after[1] != note.key[0]
                || after[6] != 0
                || after[11] != 0
                || after[15] != 0
                || !db
                    .prepare_cached(
                        "SELECT 1 FROM templates WHERE ntid=?1 AND ord=?2
                     AND NOT EXISTS(SELECT 1 FROM decks WHERE id=?3)
                     AND NOT EXISTS(SELECT 1 FROM graves WHERE type=0 AND oid=?4)
                     AND NOT EXISTS(SELECT 1 FROM revlog WHERE cid=?4)",
                    )?
                    .exists(params![
                        mid,
                        after[3].as_i64(),
                        after[2].as_i64(),
                        after[0].as_i64()
                    ])?
            {
                return Ok(None);
            }
            after[2] = 1.into();
        }
        edits.push(Change {
            table: change.table.clone(),
            key: change.key.clone(),
            before: Value::Null,
            after,
        });
    }
    Ok(Some(edits))
}
