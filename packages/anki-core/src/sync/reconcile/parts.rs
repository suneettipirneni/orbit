//! A field or card template has two unique identifiers inside one note
//! type. The primary key is its position. Its name must also be unique,
//! even while SQLite is executing a single transaction.
//!
//! ```text
//! position     before       release names      install final rows
//!     0        Front            -                   Back
//!     1        Back             -                   Front
//! ```
//!
//! Updating slot 0 immediately would fail because slot 1 still owns Back.
//! Release only the slots whose names actually change. Keep their entire
//! new rows, including Anki's field/template IDs, until all old names are
//! free. A row with a newer local edit is never passed to this code.
//!
//! Both phases run inside the same replay transaction as the note text,
//! cursor and receipt. Readers never see the gap. A failed insert restores
//! the old slots and leaves the incoming operation available for retry.

use crate::sync::rows::Table;
use rusqlite::{Connection, Result};
use serde_json::Value;

#[derive(Default)]
pub(super) struct PartMoves(Vec<(&'static Table, String, Value)>);

impl PartMoves {
    // Both projections start with (ntid, ord, name). A CSS or template
    // content change that keeps its name can use the ordinary update.
    pub(super) fn moves(table: &Table, old: &Value, new: &Value) -> bool {
        matches!(table.name, "fields" | "templates") && old[2] != new[2]
    }

    pub(super) fn release(
        &mut self,
        db: &Connection,
        table: &'static Table,
        key: String,
        old: &Value,
        new: Value,
    ) -> Result<()> {
        if !old.is_null() {
            table.write(db, &key, &Value::Null)?;
        }
        if !new.is_null() {
            self.0.push((table, key, new));
        }
        Ok(())
    }

    pub(super) fn install(self, db: &Connection) -> Result<()> {
        for (table, key, row) in self.0 {
            table.write(db, &key, &row)?;
        }
        Ok(())
    }
}
