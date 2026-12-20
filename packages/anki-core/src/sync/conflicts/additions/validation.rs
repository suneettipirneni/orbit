//! Both preview and restore check the complete batch against live SQLite.
//! A single occupied ID or incompatible sibling makes the whole set unsafe.
//!
//! One note can generate several cards. Restoring just the first free
//! card ID could leave its siblings attached to a different note. Check
//! the relationships and availability for every row as one candidate.
//! Repeat this work when saving because a local edit may have taken an ID
//! since the user opened the comparison.

use super::Change;
use rusqlite::{params, Connection, Error::InvalidQuery, Result};
use std::collections::{BTreeMap, BTreeSet};

pub(super) fn can_restore(db: &Connection, notes: &[&Change], changes: &[Change]) -> Result<bool> {
    let mut guids = BTreeSet::new();
    let mut types = BTreeMap::new();
    let mut note_ok = db.prepare_cached(
        "SELECT 1 FROM notetypes WHERE id=?1
         AND (SELECT count(*) FROM fields WHERE ntid=?1)=?2
         AND NOT EXISTS(SELECT 1 FROM notes WHERE id=?3)
         AND NOT EXISTS(SELECT 1 FROM graves WHERE type=1 AND oid=?3)",
    )?;
    for note in notes {
        let row = &note.after;
        let (Some(id), Some(guid), Some(mid), Some(fields)) = (
            row[0].as_i64(),
            row[1].as_str(),
            row[2].as_i64(),
            row[6].as_str(),
        ) else {
            return Ok(false);
        };
        if guid.is_empty()
            || !guids.insert(guid)
            || types.insert(id, mid).is_some()
            || !note_ok.exists(params![mid, fields.split('\u{1f}').count(), id])?
        {
            return Ok(false);
        }
    }
    // Schema 18 does not guarantee a GUID index. Check the collection
    // once per import instead of once per note.
    let list = serde_json::to_string(&guids).map_err(|_| InvalidQuery)?;
    if db
        .prepare_cached("SELECT 1 FROM notes WHERE guid IN (SELECT value FROM json_each(?1))")?
        .exists([list])?
    {
        return Ok(false);
    }
    let mut covered = BTreeSet::new();
    let mut keys = BTreeSet::new();
    let mut ordinals = BTreeSet::new();
    let mut card_ok = db.prepare_cached(
        "SELECT 1 FROM templates WHERE ntid=?1 AND ord=?2
         AND NOT EXISTS(SELECT 1 FROM decks WHERE id=?3)
         AND NOT EXISTS(SELECT 1 FROM cards WHERE id=?4)
         AND NOT EXISTS(SELECT 1 FROM graves WHERE type=0 AND oid=?4)
         AND NOT EXISTS(SELECT 1 FROM revlog WHERE cid=?4)",
    )?;
    for card in changes.iter().filter(|c| c.table == "cards") {
        let row = &card.after;
        let (Some(id), Some(nid), Some(did), Some(ord)) = (
            row[0].as_i64(),
            row[1].as_i64(),
            row[2].as_i64(),
            row[3].as_i64(),
        ) else {
            return Ok(false);
        };
        let Some(mid) = types.get(&nid) else {
            return Ok(false);
        };
        if row[6] != 0
            || row[11] != 0
            || row[15] != 0
            || !keys.insert(id)
            || !ordinals.insert((nid, ord))
            || !card_ok.exists(params![mid, ord, did, id])?
        {
            return Ok(false);
        }
        covered.insert(nid);
    }
    Ok(covered.len() == types.len())
}
