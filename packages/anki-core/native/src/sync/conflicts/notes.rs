//! HTML is displayed as source and restored intact. Reuse Anki's derived
//! sort field and checksum only when the retained fields are a safe unit.
//!
//! Compare three versions of each field. Base is the text before the
//! offline edit, current is what the user sees now, and retained is the
//! saved alternative. If a peer also changed an unrelated field, restoring
//! the entire old note could erase that work. In that case offer the text
//! for manual comparison without preparing an automatic replacement.

use super::{live, Change, Preview};
use rusqlite::{Connection, Result};
use serde_json::{json, Value};

fn fields(row: &Value) -> Vec<&str> {
    row[6]
        .as_str()
        .map(|s| s.split('\u{1f}').collect())
        .unwrap_or_default()
}

pub(super) fn preview(
    db: &Connection,
    change: &Change,
    source: &[(String, Option<i64>)],
) -> Result<Preview> {
    if change.table != "notes" {
        return Ok(Preview {
            view: json!({"kind":"other","fields":[]}),
            edits: vec![],
        });
    }
    let current = live(db, change)?;
    let before = &change.before;
    let after = &change.after;
    // A note can move between two unchanged note types. Their layout
    // clocks are still current, but their slots no longer correspond.
    if current.is_array() && after.is_array() && current[2] != after[2] {
        return prior_layout(db, change, &current, source);
    }
    let old = fields(before);
    let now = fields(&current);
    let retained = fields(after);
    let mut safe = !now.is_empty()
        && old.len() == now.len()
        && now.len() == retained.len()
        && [1, 2, 5, 9, 10]
            .iter()
            .all(|&i: &usize| before[i] == after[i] && current[i] == before[i]);
    let labels = db
        .prepare_cached("SELECT name FROM fields WHERE ntid=?1 ORDER BY ord")?
        .query_map([current[2].as_i64().or_else(|| after[2].as_i64())], |r| {
            r.get::<_, String>(0)
        })?
        .collect::<Result<Vec<_>>>()?;
    let mut comparisons = vec![];
    for index in 0..old.len().max(now.len()).max(retained.len()) {
        if old.get(index) == retained.get(index) && now.get(index) == retained.get(index) {
            continue;
        }
        // Never erase another field edit made after the offline fork.
        if old.get(index) == retained.get(index) {
            safe = false;
        }
        comparisons.push(json!({
            "name":labels.get(index).cloned().unwrap_or_else(||format!("Field {}",index+1)),
            "base":old.get(index),"current":now.get(index),"retained":retained.get(index)
        }));
    }
    if current[5] != after[5] {
        comparisons
            .push(json!({"name":"Tags","base":before[5],"current":current[5],"retained":after[5]}));
    }
    let mut edits = vec![];
    if safe && now != retained && labels.len() == now.len() {
        edits.push(Change {
            table: change.table.clone(),
            key: change.key.clone(),
            before: current,
            after: after.clone(),
        });
    }
    Ok(Preview {
        view: json!({"kind":"note","subject":change.key[0].to_string(),"fields":comparisons}),
        edits,
    })
}

// A different generation means the saved whole row is no longer safe
// to write back. Present the original label and, if a unique stable ID
// survived, its matching current value. Never pair values by position
// across layouts, even when both notes have the same number of fields.
pub(super) fn obsolete(db: &Connection, step: &super::branches::Step) -> Result<Preview> {
    let mut notes = step.changes.iter().filter(|c| c.table == "notes");
    let Some(note) = notes.next().filter(|_| notes.next().is_none()) else {
        return Ok(Preview {
            view: json!({"kind":"other","fields":[]}),
            edits: vec![],
        });
    };
    prior_layout(db, note, &live(db, note)?, &step.labels)
}

fn prior_layout(
    db: &Connection,
    note: &Change,
    current: &Value,
    source_labels: &[(String, Option<i64>)],
) -> Result<Preview> {
    let labels = match current[2].as_i64() {
        Some(id) if current[2] == note.after[2] => crate::sync::field_labels::read(db, id)?,
        _ => vec![],
    };
    let old = fields(&note.before);
    let now = fields(current);
    let mut comparisons = vec![];
    for (index, value) in fields(&note.after).into_iter().enumerate() {
        if old.get(index) == Some(&value) && note.before[2] == note.after[2] {
            continue;
        }
        let source = source_labels.get(index);
        let name = source
            .map(|(name, _)| name.clone())
            .unwrap_or_else(|| format!("Previous field {}", index + 1));
        let matching = source.and_then(|(_, id)| *id).and_then(|id| {
            if source_labels
                .iter()
                .filter(|(_, other)| *other == Some(id))
                .count()
                != 1
            {
                return None;
            }
            let mut slots = labels
                .iter()
                .enumerate()
                .filter(|(_, (_, other))| *other == Some(id));
            let (slot, _) = slots.next()?;
            if slots.next().is_some() {
                return None;
            }
            now.get(slot)
        });
        comparisons
            .push(json!({"name":name,"base":old.get(index),"current":matching,"retained":value}));
    }
    Ok(Preview {
        view: json!({"kind":"note","subject":note.key[0].to_string(),"fields":comparisons}),
        edits: vec![],
    })
}
