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

pub(super) fn preview(db: &Connection, change: &Change) -> Result<Preview> {
    if change.table != "notes" {
        return Ok(Preview {
            view: json!({"kind":"other","fields":[]}),
            edits: vec![],
        });
    }
    let current = live(db, change)?;
    let before = &change.before;
    let after = &change.after;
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
