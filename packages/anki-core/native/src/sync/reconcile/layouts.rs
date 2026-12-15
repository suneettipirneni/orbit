//! A page can end between two decisions. Keep one coherent field order
//! on screen even if the app is killed at that boundary.
//!
//! ```text
//! received                   confirmed order     visible order
//! local edit pending         Front, Back         Front, Back + edit
//! peer swap accepted         Back, Front         Front, Back + edit
//!       ... restart ...
//! local edit rejected        Back, Front         Back, Front
//! ```
//!
//! The opposite race needs the same protection. A remote answer cannot
//! be published by slot while a provisional local swap is still visible.
//! Reuse the existing shadow count. Each hold adds one reference, even
//! if many more edits arrive. The last local echo releases all rows in
//! this layout in the same transaction as its cursor.

use super::parts::PartMoves;
use crate::sync::{
    apply::Decoded,
    packet,
    rows::{Table, TABLES},
    versions::{self, containers, layouts},
};
use rusqlite::{params, Connection, Error::InvalidQuery, OptionalExtension, Result};
use serde_json::Value;
use std::collections::BTreeMap;

struct Hold {
    key: String,
    generation: String,
    release: bool,
}

#[derive(Default)]
pub(in crate::sync) struct Holds {
    types: BTreeMap<i64, Hold>,
    // New cards reference their note by ID. Holding only the note
    // would expose a review card whose question does not exist yet.
    notes: BTreeMap<i64, i64>,
}

impl Holds {
    pub(in crate::sync) fn prepare(db: &Connection, decoded: &Decoded, own: bool) -> Result<Self> {
        let mut holds = Self::default();
        if !decoded.packet.body.starts_with(versions::LAYOUT)
            || (!own && decoded.claims.verdict == versions::Verdict::Conflict)
        {
            return Ok(holds);
        }
        let secret = packet::secret(db)?;
        let mut pending = db.prepare_cached(
            "SELECT op FROM orbit_proposals WHERE resource=?1 ORDER BY seq DESC LIMIT 1",
        )?;
        for (id, kind) in layouts::dependencies(&decoded.changes)? {
            let key = layouts::resource(&secret, id);
            let active = layouts::visible(db, &key)?;
            if own && active.is_none() {
                continue;
            }
            let members = pending.exists([format!("m:{key}")])?;
            let generation = if let Some(prior) = active {
                prior
            } else {
                if !members {
                    continue;
                }
                let life = format!("g:{key}");
                let local: Option<String> = pending.query_row([&life], |r| r.get(0)).optional()?;
                // Parallel text edits under the same order can be
                // published normally. Hold only a race with a replacement.
                if kind != containers::REPLACE && local.is_none() {
                    continue;
                }
                match local {
                    Some(id) => id,
                    None => containers::version(db, &life)?,
                }
            };
            holds.types.insert(
                id,
                Hold {
                    key,
                    generation,
                    release: own && !members,
                },
            );
        }
        if !holds.is_empty() {
            for note in decoded.changes.iter().filter(|c| c.table == "notes") {
                if let (Some(id), Some(model)) = (note.key[0].as_i64(), note.after[2].as_i64()) {
                    if holds.types.contains_key(&model) {
                        holds.notes.insert(id, model);
                    }
                }
            }
        }
        Ok(holds)
    }

    pub(in crate::sync) fn is_empty(&self) -> bool {
        self.types.is_empty()
    }

    // Add a durable reference only after the full operation has passed
    // merge checks. Never withhold an unrelated note type or a grade.
    pub(super) fn hold(
        &self,
        db: &Connection,
        table: &Table,
        k: &str,
        base: &Value,
        value: &Value,
    ) -> Result<i64> {
        let slot = match table.name {
            "cards" => 1,
            "notes" => 2,
            "fields" | "templates" | "notetypes" => 0,
            _ => return Ok(0),
        };
        let mut added = 0;
        for row in [base, value] {
            let model = row[slot].as_i64().and_then(|id| {
                if table.name == "cards" {
                    self.notes.get(&id).copied()
                } else {
                    Some(id)
                }
            });
            let Some(hold) = model.and_then(|id| self.types.get(&id)) else {
                continue;
            };
            db.execute(
                "INSERT OR IGNORE INTO orbit_shadow VALUES('layout',?1,?2,1)",
                params![hold.key, hold.generation],
            )?;
            let inserted = db.execute(
                "INSERT OR IGNORE INTO orbit_shadow VALUES(?1,json_array(?2,?3),'null',1)",
                params![format!("layout:{}", hold.key), table.name, k],
            )?;
            if inserted == 1 {
                db.execute(
                    "INSERT INTO orbit_shadow VALUES(?1,?2,?3,1)
                    ON CONFLICT(kind,k) DO UPDATE SET pending=pending+1",
                    params![table.name, k, base.to_string()],
                )?;
                added += 1;
            }
            if base[slot] == value[slot] {
                break;
            }
        }
        Ok(added)
    }

    pub(super) fn finish(
        self,
        db: &Connection,
        moves: &mut PartMoves,
        changed: &mut Vec<String>,
    ) -> Result<()> {
        for hold in self.types.into_values().filter(|h| h.release) {
            let mut remove = db.prepare_cached(
                "DELETE FROM orbit_shadow WHERE kind=?1
                RETURNING json_extract(k,'$[0]'),json_extract(k,'$[1]')",
            )?;
            let mut rows = remove.query([format!("layout:{}", hold.key)])?;
            while let Some(row) = rows.next()? {
                let kind: String = row.get(0)?;
                let k: String = row.get(1)?;
                let table = TABLES.iter().find(|t| t.name == kind).ok_or(InvalidQuery)?;
                let (remaining, data):(i64,String)=db.query_row(
                    "UPDATE orbit_shadow SET pending=pending-1 WHERE kind=?1 AND k=?2 RETURNING pending,confirmed",
                    params![kind,k], |r|Ok((r.get(0)?,r.get(1)?)))?;
                if remaining > 0 {
                    continue;
                }
                db.execute(
                    "DELETE FROM orbit_shadow WHERE kind=?1 AND k=?2",
                    params![kind, k],
                )?;
                let value: Value = serde_json::from_str(&data).map_err(|_| InvalidQuery)?;
                let live = table.read(db, &k)?;
                if live == value {
                    continue;
                }
                changed.push(table.invalidation(&k));
                // Release old unique names before installing any new
                // positions, just as on ordinary replay.
                if PartMoves::moves(table, &live, &value) {
                    moves.release(db, table, k, &live, value)?;
                } else {
                    table.write(db, &k, &value)?;
                }
            }
            db.execute(
                "DELETE FROM orbit_shadow WHERE kind='layout' AND k=?1",
                [hold.key],
            )?;
        }
        Ok(())
    }
}
