//! The projection order is part of the encrypted format. Numeric indexes
//! in merge, review and versions refer to this order, which can differ from
//! the physical table layout. Changing an index requires checking capture,
//! validation, version claims, compact codecs and replay together.
//!
//! ```text
//! local SQL row -> projected values -> sealed Change
//! opened Change -> known table spec -> bound key and values -> SQL
//! ```
//!
//! A missing row is represented by a null image. Insertions have a missing
//! before image, deletions a missing after image. Keep that distinction
//! when handling nullable values inside a present row.

use rusqlite::{params_from_iter, Connection, OptionalExtension, Result};
use serde::{Deserialize, Serialize};
use serde_json::Value;

// Only these schema-18 projections may cross the wire. No peer-supplied SQL,
// table names or column names are interpolated into database commands.
pub struct Table {
    pub name: &'static str,
    pub(super) columns: &'static str,
    keys: usize,
    blobs: &'static [usize],
}

const fn table(
    name: &'static str,
    columns: &'static str,
    keys: usize,
    blobs: &'static [usize],
) -> Table {
    Table {
        name,
        columns,
        keys,
        blobs,
    }
}

pub const TABLES: &[Table] = &[
    table(
        "cards",
        "id,nid,did,ord,mod,usn,type,queue,due,ivl,factor,reps,lapses,left,odue,odid,flags,data",
        1,
        &[],
    ),
    table(
        "notes",
        "id,guid,mid,mod,usn,tags,flds,sfld,csum,flags,data",
        1,
        &[],
    ),
    table(
        "revlog",
        "id,cid,usn,ease,ivl,lastIvl,factor,time,type",
        1,
        &[],
    ),
    table("decks", "id,name,mtime_secs,usn,common,kind", 1, &[4, 5]),
    table("config", "key,usn,mtime_secs,val", 1, &[3]),
    // Virtual rows backed by allowlisted dictionaries in config.
    table("library", "group_name,item_name,value", 2, &[]),
    table("deck_config", "id,name,mtime_secs,usn,config", 1, &[4]),
    table("notetypes", "id,name,mtime_secs,usn,config", 1, &[4]),
    table("fields", "ntid,ord,name,config", 2, &[3]),
    table("templates", "ntid,ord,name,mtime_secs,usn,config", 2, &[5]),
    table("tags", "tag,usn,collapsed,config", 1, &[3]),
    table("orbit_sets", "id,name,deleted_at", 1, &[]),
    table("orbit_set_cards", "set_id,guid,ord,included", 3, &[]),
    // A decision travels in the same transaction as its compensating rows.
    table("orbit_resolutions", "id,choice,version", 1, &[]),
    table("graves", "oid,type,usn", 2, &[]),
];

#[derive(Clone, Serialize, Deserialize, Debug)]
pub struct Change {
    pub table: String,
    pub key: Value,
    pub before: Value,
    pub after: Value,
}

impl Change {
    pub fn spec(&self) -> Result<&'static Table> {
        let spec = TABLES
            .iter()
            .find(|t| t.name == self.table)
            .ok_or(rusqlite::Error::InvalidQuery)?;
        if self.key.as_array().map(Vec::len) != Some(spec.keys)
            || !self
                .key
                .as_array()
                .unwrap()
                .iter()
                .all(|k| k.is_i64() || k.is_string())
        {
            return Err(rusqlite::Error::InvalidQuery);
        }
        for value in [&self.before, &self.after] {
            if !value.is_null() {
                let row = value.as_array().ok_or(rusqlite::Error::InvalidQuery)?;
                if row.len() != spec.columns.split(',').count()
                    || row[..spec.keys] != self.key.as_array().unwrap()[..]
                {
                    return Err(rusqlite::Error::InvalidQuery);
                }
            }
        }
        if self.table == "config"
            && !super::settings::changed(&self.key, &self.before, &self.after)?
        {
            return Err(rusqlite::Error::InvalidQuery);
        }
        if matches!(self.table.as_str(), "orbit_sets" | "orbit_set_cards") {
            super::sets::validate(self)?;
        }
        if self.table == "library" {
            super::library::validate(self)?;
        }
        Ok(spec)
    }
}

impl Table {
    pub(super) fn invalidation(&self, key: &str) -> String {
        // Saved-search names belong in the encrypted payload and local
        // comparison UI. Keep them out of tab and process notifications.
        if matches!(self.name, "orbit_sets" | "orbit_set_cards") {
            return "studySets".into();
        }
        if self.name == "library" {
            return self.name.to_string();
        }
        format!("{}:{}", self.name, key)
    }

    fn projection(&self) -> String {
        let cells = self
            .columns
            .split(',')
            .enumerate()
            .map(|(i, c)| {
                if self.blobs.contains(&i) {
                    format!("CASE WHEN {c} IS NOT NULL THEN hex({c}) END")
                } else {
                    c.to_string()
                }
            })
            .collect::<Vec<_>>()
            .join(",");
        format!("json_array({cells})")
    }

    fn predicate(&self, prefix: &str) -> String {
        self.columns
            .split(',')
            .take(self.keys)
            .enumerate()
            .map(|(i, c)| {
                if prefix.is_empty() {
                    format!("{c}=json_extract(?1,'$[{i}]')")
                } else {
                    format!("{c}={prefix}.{c}")
                }
            })
            .collect::<Vec<_>>()
            .join(" AND ")
    }

    // Capture the first pre-image even if a single operation updates a row
    // repeatedly. BEFORE INSERT also sees a row about to be replaced by Anki.
    pub fn install(&self, db: &Connection) -> Result<()> {
        let name = self.name;
        if name == "library" {
            return Ok(());
        }
        for (event, alias) in [("insert", "new"), ("update", "old"), ("delete", "old")] {
            let key = self
                .columns
                .split(',')
                .take(self.keys)
                .map(|c| format!("{alias}.{c}"))
                .collect::<Vec<_>>()
                .join(",");
            let filter = if name == "config" {
                super::settings::trigger_condition(alias)
            } else {
                String::new()
            };
            let before = self.projection();
            let where_key = self.predicate(alias);
            db.execute_batch(&format!(
                "CREATE TEMP TRIGGER IF NOT EXISTS orbit_{name}_{event} BEFORE {event} ON main.{name}
                 WHEN (SELECT enabled FROM orbit_local){filter}
                 BEGIN
                    INSERT INTO orbit_touched(kind,k,prior)
                    SELECT '{name}',json_array({key}),(SELECT {before} FROM {name} WHERE {where_key})
                    WHERE NOT EXISTS (SELECT 1 FROM orbit_touched WHERE kind='{name}' AND k=json_array({key}));
                 END;"
            ))?;
        }
        Ok(())
    }

    pub fn read(&self, db: &Connection, key: &str) -> Result<Value> {
        if self.name == "library" {
            return super::library::read(db, key);
        }
        let sql = format!(
            "SELECT {} FROM {} WHERE {}",
            self.projection(),
            self.name,
            self.predicate("")
        );
        let data: Option<String> = db
            .prepare_cached(&sql)?
            .query_row([key], |r| r.get(0))
            .optional()?;
        Ok(data
            .map(|s| serde_json::from_str(&s))
            .transpose()
            .map_err(|_| rusqlite::Error::InvalidQuery)?
            .unwrap_or(Value::Null))
    }

    pub(super) fn cells(&self, value: &Value) -> Result<Vec<rusqlite::types::Value>> {
        use rusqlite::types::Value as Cell;
        let mut cells = Vec::new();
        for (i, v) in value
            .as_array()
            .ok_or(rusqlite::Error::InvalidQuery)?
            .iter()
            .enumerate()
        {
            cells.push(match v {
                Value::Null => Cell::Null,
                Value::Number(n) if n.is_i64() => Cell::Integer(n.as_i64().unwrap()),
                Value::Number(n) if n.is_f64() => Cell::Real(n.as_f64().unwrap()),
                Value::String(s) if self.blobs.contains(&i) => {
                    Cell::Blob(hex::decode(s).map_err(|_| rusqlite::Error::InvalidQuery)?)
                }
                Value::String(s) => Cell::Text(s.clone()),
                _ => return Err(rusqlite::Error::InvalidQuery),
            });
        }
        Ok(cells)
    }

    pub fn write(&self, db: &Connection, key: &str, value: &Value) -> Result<()> {
        if self.name == "library" {
            return super::library::write(db, key, value);
        }
        if value.is_null() {
            db.prepare_cached(&format!(
                "DELETE FROM {} WHERE {}",
                self.name,
                self.predicate("")
            ))?
            .execute([key])?;
            return Ok(());
        }
        let cells = self.cells(value)?;
        let names = self.columns.split(',').collect::<Vec<_>>();
        // The tag primary key uses Anki's unicase collation. Install the
        // confirmed spelling even if a provisional registration exists.
        let first = if self.name == "tags" { 0 } else { self.keys };
        let updates = names[first..]
            .iter()
            .map(|c| format!("{c}=excluded.{c}"))
            .collect::<Vec<_>>()
            .join(",");
        let sql = format!(
            "INSERT INTO {} ({}) VALUES ({}) ON CONFLICT ({}) DO UPDATE SET {updates}",
            self.name,
            self.columns,
            vec!["?"; names.len()].join(","),
            names[..self.keys].join(",")
        );
        db.prepare_cached(&sql)?.execute(params_from_iter(cells))?;
        Ok(())
    }
}
