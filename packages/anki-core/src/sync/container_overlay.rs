//! A card needs its deck. A deck needs its scheduling preset. After a
//! restart the app may need to study for days before the next log entry
//! arrives, so the visible rows must still form a usable collection.
//!
//! Example with a phone that assigned deck D to preset P while offline.
//!
//!   relay order       confirmed P     phone shows       pending on phone
//!   before sync       present         D uses P          assign D to P
//!   Mac removes P     absent          D uses P (held)   assign D to P
//!   phone rejected    absent          D uses Default    none
//!
//! If assignment wins instead, publish P alongside D even when a pending
//! local deletion has hidden P. Keeping a row visible never changes the
//! server's version. The hold and its release are durable parts of replay.

use super::{names, packet, rows::TABLES, versions::containers::Parent};
use rusqlite::{params, Connection, Error::InvalidQuery, OptionalExtension, Result};
use serde_json::Value;

impl Parent {
    // Keep the original deckHold spelling for restarts across upgrades.
    fn rows(self) -> (&'static str, &'static str, i64) {
        match self {
            Self::Deck(id) => ("decks", "deckHold", id),
            Self::Preset(id) => ("deck_config", "presetHold", id),
        }
    }
}

// A deletion won. Add one reference to the shadow until the final
// proposal targeting this parent has received its ordered decision.
pub(super) fn hold(db: &Connection, table: &str, key: &str, live: &Value) -> Result<bool> {
    let id = || live[0].as_i64().ok_or(InvalidQuery);
    let parent = match table {
        "decks" => Parent::Deck(id()?),
        "deck_config" => Parent::Preset(id()?),
        _ => return Ok(false),
    };
    let (_, marker, _) = parent.rows();
    let members = format!("m:{}", parent.resource(&packet::secret(db)?));
    if !db
        .prepare_cached("SELECT 1 FROM orbit_proposals WHERE resource=?1")?
        .exists([&members])?
    {
        return Ok(false);
    }
    db.execute(
        "INSERT INTO orbit_shadow VALUES(?1,?2,?3,1)",
        params![marker, key, members],
    )?;
    db.execute(
        "INSERT INTO orbit_shadow VALUES(?1,?2,'null',1)",
        params![table, key],
    )?;
    Ok(true)
}

fn release(db: &Connection, table: &str, marker: &str, key: &str) -> Result<bool> {
    let released = db
        .prepare_cached(
            "DELETE FROM orbit_shadow WHERE kind=?1 AND k=?2
             AND NOT EXISTS(SELECT 1 FROM orbit_proposals WHERE resource=orbit_shadow.confirmed)",
        )?
        .execute(params![marker, key])?;
    if released == 0 {
        return Ok(false);
    }
    let pending: i64 = db
        .prepare_cached(
            "UPDATE orbit_shadow SET pending=pending-1 WHERE kind=?1 AND k=?2 RETURNING pending",
        )?
        .query_row(params![table, key], |r| r.get(0))?;
    Ok(pending == 0)
}

pub(super) fn finish(
    db: &Connection,
    parents: &[Parent],
    own: bool,
    accepted: bool,
    changed: &mut Vec<String>,
) -> Result<()> {
    for parent in parents {
        let (table, marker, id) = parent.rows();
        let key = format!("[{id}]");
        let flush = own && release(db, table, marker, &key)?;
        // An accepted local creation can already have a later removal
        // queued. Its own receipt must not undo that optimistic removal.
        if !flush && (own || !accepted) {
            continue;
        }
        let shadow: Option<String> = db
            .prepare_cached("SELECT confirmed FROM orbit_shadow WHERE kind=?1 AND k=?2")?
            .query_row(params![table, key], |r| r.get(0))
            .optional()?;
        let Some(data) = shadow else { continue };
        let spec = TABLES
            .iter()
            .find(|t| t.name == table)
            .ok_or(InvalidQuery)?;
        let live = spec.read(db, &key)?;
        if flush {
            db.execute(
                "DELETE FROM orbit_shadow WHERE kind=?1 AND k=?2",
                params![table, key],
            )?;
        } else if !live.is_null() {
            continue;
        }
        let mut value: Value = serde_json::from_str(&data).map_err(|_| InvalidQuery)?;
        if value != live {
            if matches!(parent, Parent::Deck(_)) {
                let confirmed = value.clone();
                names::resolve(table, db, &confirmed, &mut value, true, changed)?;
            }
            spec.write(db, &key, &value)?;
            changed.push(spec.invalidation(&key));
        }
    }
    Ok(())
}
