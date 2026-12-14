//! Two offline creations can share a title. Resolve collisions at display
//! time so merely opening the list does not create another synchronized
//! rename. The ID still targets the same set if a competing name disappears
//! and the suffix shown to the user changes.

use super::Card;
use rusqlite::{Connection, Result};
use serde_json::{json, Value};
use std::collections::HashSet;

// Offline devices may choose the same title for distinct sets. Derive
// display names in stable ID order, keeping both identities and all cards.
pub(super) fn titles(db: &Connection) -> Result<Vec<(String, String, i64)>> {
    let mut stmt = db.prepare_cached(
        "SELECT id,name,deleted_at FROM orbit_sets
        WHERE deleted_at=0 OR deleted_at>=unixepoch()*1000-2592000000
        ORDER BY deleted_at,id",
    )?;
    let mut used = HashSet::from(["unsuspended today".to_string()]);
    let mut result = Vec::new();
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let name: String = row.get(1)?;
        let mut display = name.clone();
        let mut number = 2;
        while !used.insert(display.to_lowercase()) {
            let suffix = format!(" ({number})");
            let mut prefix = name.clone();
            while prefix.encode_utf16().count() + suffix.len() > 180 {
                prefix.pop();
            }
            display = format!("{prefix}{suffix}");
            number += 1;
        }
        result.push((row.get(0)?, display, row.get(2)?));
    }
    result.sort_by_cached_key(|(_, name, deleted)| (*deleted != 0, name.to_lowercase()));
    Ok(result)
}

pub(in crate::sync) fn list(
    db: &Connection,
    id: Option<&str>,
    include_refs: bool,
) -> Result<Value> {
    let mut sets = vec![];
    let mut refs = db
        .prepare_cached("SELECT guid,ord FROM orbit_set_cards WHERE set_id=?1 ORDER BY guid,ord")?;
    let mut count = db.prepare_cached("SELECT count(*) FROM orbit_set_cards WHERE set_id=?1")?;
    for (key, name, deleted) in titles(db)? {
        if id.is_some_and(|id| id != key) {
            continue;
        }
        let mut item = json!({"id":key,"name":name});
        if deleted != 0 {
            item["deletedAt"] = json!(deleted);
        }
        if include_refs && deleted == 0 {
            let cards = refs
                .query_map([&key], |r| {
                    Ok(Card {
                        note_guid: r.get(0)?,
                        card_ord: r.get(1)?,
                    })
                })?
                .collect::<Result<Vec<_>>>()?;
            item["count"] = json!(cards.len());
            item["refs"] = json!(cards);
        } else {
            item["count"] = json!(count.query_row([&key], |r| r.get::<_, i64>(0))?);
            item["refs"] = json!([]);
        }
        sets.push(item);
    }
    Ok(json!({"sets":sets}))
}
