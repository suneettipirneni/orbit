//! Anki stores a note's tags in one space-delimited column. Use the same
//! case-insensitive membership identity for version claims and local replay.
//!
//! Imagine a note initially tagged "exam". The phone adds "week1" while
//! the Mac adds "hard". Replacing the complete text would drop one tag.
//! Compare memberships individually so both additions can survive. Removing
//! a tag or changing its spelling carries more intent and needs the version
//! of the membership the editor actually saw.

use super::rows::Change;
use rusqlite::{Connection, OptionalExtension, Result};
use serde_json::Value;
use std::{
    collections::BTreeMap,
    hash::{Hash, Hasher},
};
use unicase::UniCase;

// Pinned unicase 2.6 writes folded UTF-8 to its hasher. Capture that
// exact input (including multi-character folds such as ß -> ss). Never
// use a platform-dependent Rust hash value for a persistent wire ID.
#[derive(Default)]
struct Folded(Vec<u8>);
impl Hasher for Folded {
    fn write(&mut self, bytes: &[u8]) {
        self.0.extend_from_slice(bytes);
    }
    fn finish(&self) -> u64 {
        unreachable!("only the folded bytes are used")
    }
}

fn parse(tags: &str) -> BTreeMap<Vec<u8>, &str> {
    tags.split([' ', '\u{3000}'])
        .filter(|s| !s.is_empty())
        .map(|name| {
            let mut folded = Folded::default();
            UniCase::new(name).hash(&mut folded);
            (folded.0, name)
        })
        .collect()
}

// A spelling change still needs a conditional version, even when both
// spellings address the same membership.
pub(super) fn changes<'a>(before: &'a str, after: &'a str) -> BTreeMap<Vec<u8>, Option<&'a str>> {
    let mut old = parse(before);
    let mut delta = BTreeMap::new();
    for (key, name) in parse(after) {
        if old.remove(&key) != Some(name) {
            delta.insert(key, Some(name));
        }
    }
    delta.extend(old.into_keys().map(|k| (k, None)));
    delta
}

pub(super) fn edited(change: &Change) -> bool {
    change.table == "notes"
        && change.before[5].is_string()
        && change.after[5].is_string()
        && change.before[5] != change.after[5]
}

// Only pure additions can replay across a stale predecessor. Anki may
// also register those tags in its catalog in the same transaction.
pub(super) fn additions_only(changes: &[Change]) -> bool {
    changes.iter().all(|change| {
        let (old, new) = (&change.before, &change.after);
        if change.table == "tags" {
            return old.is_null() && new.is_array();
        }
        if !edited(change) || (0..11).any(|i| !matches!(i, 3..=5) && old[i] != new[i]) {
            return false;
        }
        let before = parse(old[5].as_str().unwrap());
        let after = parse(new[5].as_str().unwrap());
        before.len() < after.len()
            && before
                .iter()
                .all(|(key, name)| after.get(key) == Some(name))
    })
}

pub(super) fn merge<'a>(before: &'a str, after: &'a str, current: &'a str) -> String {
    let mut live = parse(current);
    let old = parse(before);
    for (key, value) in changes(before, after) {
        match value {
            None => {
                live.remove(&key);
            }
            Some(name) if old.contains_key(&key) => {
                live.insert(key, name);
            }
            // Keep the first confirmed spelling on a duplicate addition.
            Some(name) => {
                live.entry(key).or_insert(name);
            }
        }
    }
    if live.is_empty() {
        String::new()
    } else {
        format!(" {} ", live.into_values().collect::<Vec<_>>().join(" "))
    }
}

// A tag's display spelling doubles as its primary key. SQLite compares
// that column with Anki's unicase collation. Only this table may change
// the spelling of its key in place. An unrelated name still needs its
// own deletion and insertion, each validated against its own row.
pub(super) fn same_name(left: &Value, right: &Value) -> bool {
    match (left.as_str(), right.as_str()) {
        (Some(a), Some(b)) => UniCase::new(a) == UniCase::new(b),
        _ => false,
    }
}

// Each queued command adds one pending reference to a single confirmed
// row. Reuse its first key until *all* of the commands have echoed.
//
//   command            shadow key     pending     visible spelling
//   add Physics        Physics           1        Physics
//   rename physics     Physics           2        physics
//   add echoed         Physics           1        physics
//   rename echoed      (retired)         0        physics
//
// Using the latest spelling as a second key would let the first echo
// publish over the user's newer edit and leave an orphaned shadow.
pub(super) fn shadow_key(db: &Connection, key: String) -> Result<String> {
    let local = db
        .prepare_cached("SELECT k FROM orbit_shadow WHERE kind='tags' AND k=?1 COLLATE unicase")?
        .query_row([&key], |row| row.get(0))
        .optional()?;
    Ok(local.unwrap_or(key))
}
