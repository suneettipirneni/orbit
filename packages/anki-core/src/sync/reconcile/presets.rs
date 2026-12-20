//! The relay can compare only the versions present when a write was
//! sealed. A phone returning with a pre-v6 outbox can supply either
//! half of this race without declaring the relationship.
//!
//!   order 1    remove P -> assign D to P   (missing destination)
//!   order 2    assign D to P -> remove P   (unseen dependent)
//!
//! Verify the result of the whole operation before publishing any row.
//! Removing P and moving every deck off P in that same save is valid.
//! Read the confirmed history, even on the sender. Its working copy may
//! already include a later offline assignment that other devices lack.

use crate::sync::versions::presets::{assigned, from_kind};
use rusqlite::{Connection, Error::InvalidQuery, Result};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Default)]
pub(super) struct References {
    removed: BTreeSet<i64>,
    created: BTreeSet<i64>,
    assignments: BTreeMap<i64, Option<i64>>,
}

impl References {
    pub(super) fn observe(&mut self, table: &str, before: &Value, after: &Value) -> Result<()> {
        match table {
            "deck_config" if before.is_null() != after.is_null() => {
                if after.is_null() {
                    self.removed.insert(before[0].as_i64().ok_or(InvalidQuery)?);
                } else {
                    self.created.insert(after[0].as_i64().ok_or(InvalidQuery)?);
                }
            }
            // Daily counters live in column 4. A normal grade leaves
            // kind (5) unchanged and does no extra database reads.
            "decks" if before[5] != after[5] => {
                let next = assigned(after)?;
                if assigned(before)? != next {
                    let id = before[0]
                        .as_i64()
                        .or_else(|| after[0].as_i64())
                        .ok_or(InvalidQuery)?;
                    self.assignments.insert(id, next);
                }
            }
            _ => {}
        }
        Ok(())
    }

    pub(super) fn valid(&self, db: &Connection) -> Result<bool> {
        let required: BTreeSet<_> = self.assignments.values().flatten().copied().collect();
        for id in required {
            if self.removed.contains(&id) {
                return Ok(false);
            }
            if id == 1 || self.created.contains(&id) {
                continue;
            }
            let present: bool = db.prepare_cached(
                "SELECT coalesce(
                   (SELECT confirmed!='null' FROM orbit_shadow WHERE kind='deck_config' AND k=json_array(?1)),
                   EXISTS(SELECT 1 FROM deck_config WHERE id=?1))",
            )?.query_row([id], |row| row.get(0))?;
            if !present {
                return Ok(false);
            }
        }
        if self.removed.is_empty() {
            return Ok(true);
        }
        // Only removal requires looking at all decks. Preset IDs are
        // inside Anki's binary kind column, so inspect one blob at a
        // time. A hidden deck still counts if its removal isn't final.
        let mut query = db.prepare_cached(
            "SELECT d.id,hex(d.kind) FROM decks d WHERE NOT EXISTS(
               SELECT 1 FROM orbit_shadow WHERE kind='decks' AND k=json_array(d.id))
             UNION ALL
             SELECT json_extract(confirmed,'$[0]'),json_extract(confirmed,'$[5]')
             FROM orbit_shadow WHERE kind='decks' AND confirmed!='null'",
        )?;
        let mut rows = query.query([])?;
        while let Some(row) = rows.next()? {
            if self.assignments.contains_key(&row.get::<_, i64>(0)?) {
                continue;
            }
            let bytes = hex::decode(row.get::<_, String>(1)?).map_err(|_| InvalidQuery)?;
            if from_kind(&bytes)?.is_some_and(|id| self.removed.contains(&id)) {
                return Ok(false);
            }
        }
        Ok(true)
    }
}
