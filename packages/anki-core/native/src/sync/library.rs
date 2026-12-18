//! Anki persists a whole dictionary per config key. Project each entry as
//! a separate sync row so an offline edit never replaces a sibling entry.
//!
//! For example, two devices can each change a different item in the same
//! dictionary. Sending the entire dictionary would make the second writer
//! restore its older copy of the first item. Split changes by item before
//! sealing. When applying them, update just the named item in the local map.

use super::rows::Change;
use rusqlite::{params, Connection, Error::InvalidQuery, OptionalExtension, Result};
use serde_json::{json, Map, Value};
use std::collections::BTreeSet;

pub(super) const MAPS: &[&str] = &["orbitDeckCovers", "savedFilters", "flagLabels"];
type Items = Map<String, Value>;

// Normalize the previous cover format at the boundary. Never send arbitrary
// add-on fields from an object occupying one of these config keys.
pub(crate) fn item(group: &str, name: &str, value: &Value) -> Option<Value> {
    match group {
        "savedFilters" if !name.trim().is_empty() && value.is_string() => Some(value.clone()),
        "flagLabels"
            if matches!(name, "1" | "2" | "3" | "4" | "5" | "6" | "7") && value.is_string() =>
        {
            Some(value.clone())
        }
        "orbitDeckCovers" => {
            let id = name.parse::<u64>().ok()?;
            if !(1..=9007199254740991).contains(&id) || id.to_string() != name {
                return None;
            }
            let fields = value.as_object()?;
            let token = |key| {
                fields.get(key)?.as_str().filter(|s| {
                    (1..=24).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_lowercase())
                })
            };
            let (symbol, lettering) = if fields.contains_key("face") && fields.contains_key("sky") {
                ("none", "hidden")
            } else {
                (token("symbol")?, token("lettering")?)
            };
            Some(
                json!({"tone":token("tone")?, "scene":token("scene")?, "symbol":symbol, "lettering":lettering}),
            )
        }
        _ => None,
    }
}

fn stored(db: &Connection, group: &str) -> Result<Option<Items>> {
    let bytes: Option<Vec<u8>> = db
        .prepare_cached("SELECT CAST(val AS BLOB) FROM config WHERE key=?1")?
        .query_row([group], |r| r.get(0))
        .optional()?;
    match bytes {
        Some(raw) => Ok(serde_json::from_slice(&raw).ok()),
        None => Ok(Some(Items::new())),
    }
}

// Pairing and the native library use the same read-only projection.
pub(super) fn snapshot(db: &Connection) -> Result<Value> {
    let mut result = json!({});
    for group in MAPS {
        // Damaged add-on config must not prevent opening a local deck tree.
        // Keep writes strict so they never overwrite an unreadable map.
        let items = stored(db, group)?
            .unwrap_or_default()
            .iter()
            .filter_map(|(name, v)| item(group, name, v).map(|value| (name.clone(), value)))
            .collect();
        result[*group] = Value::Object(items);
    }
    Ok(result)
}

fn dictionary(row: &Value) -> Result<Items> {
    if row.is_null() {
        return Ok(Items::new());
    }
    let raw = hex::decode(row[3].as_str().ok_or(InvalidQuery)?).map_err(|_| InvalidQuery)?;
    serde_json::from_slice(&raw).map_err(|_| InvalidQuery)
}

fn project(group: &str, name: &str, values: &Items) -> Value {
    values
        .get(name)
        .and_then(|v| item(group, name, v))
        .map_or(Value::Null, |v| json!([group, name, v]))
}

pub(super) fn capture(
    group: &str,
    before: &Value,
    after: &Value,
    changes: &mut Vec<Change>,
) -> Result<()> {
    let old = dictionary(before)?;
    let new = dictionary(after)?;
    for name in old.keys().chain(new.keys()).collect::<BTreeSet<_>>() {
        let before = project(group, name, &old);
        let after = project(group, name, &new);
        if before != after {
            changes.push(Change {
                table: "library".into(),
                key: json!([group, name]),
                before,
                after,
            });
        }
    }
    Ok(())
}

pub(super) fn validate(change: &Change) -> Result<()> {
    let group = change.key[0].as_str().ok_or(InvalidQuery)?;
    let name = change.key[1].as_str().ok_or(InvalidQuery)?;
    if change.before == change.after || !MAPS.contains(&group) {
        return Err(InvalidQuery);
    }
    for row in [&change.before, &change.after] {
        if !row.is_null() && item(group, name, &row[2]).as_ref() != Some(&row[2]) {
            return Err(InvalidQuery);
        }
    }
    Ok(())
}

fn key_parts(key: &str) -> Result<[String; 2]> {
    let pair: [String; 2] = serde_json::from_str(key).map_err(|_| InvalidQuery)?;
    if !MAPS.contains(&pair[0].as_str()) {
        return Err(InvalidQuery);
    }
    Ok(pair)
}

pub(super) fn read(db: &Connection, key: &str) -> Result<Value> {
    let [group, name] = key_parts(key)?;
    Ok(project(
        &group,
        &name,
        &stored(db, &group)?.ok_or(InvalidQuery)?,
    ))
}

pub(super) fn write(db: &Connection, key: &str, row: &Value) -> Result<()> {
    let [group, name] = key_parts(key)?;
    // Re-read at publication so an atomic rename sees the earlier half of
    // this transaction and any outstanding local edits to the same map.
    let mut items = stored(db, &group)?.ok_or(InvalidQuery)?;
    if row.is_null() {
        items.remove(&name);
    } else {
        items.insert(name, row[2].clone());
    }
    let bytes = serde_json::to_vec(&items).map_err(|_| InvalidQuery)?;
    db.prepare_cached(
        "INSERT INTO config(key,usn,mtime_secs,val) VALUES(?1,-1,unixepoch(),?2)
        ON CONFLICT(key) DO UPDATE SET usn=-1,mtime_secs=excluded.mtime_secs,val=excluded.val",
    )?
    .execute(params![group, bytes])?;
    Ok(())
}
