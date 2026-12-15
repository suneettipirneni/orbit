//! Decks and note types both use an ID for references and a unique,
//! case-insensitive name for display. Two offline package imports can
//! introduce different note types both called "Basic". Dropping either
//! row would strand its notes. Change only the display name, leaving
//! each ID, field layout and card template connected to its own notes.
//!
//!   relay order         A imports Basic (ID 10) -> B imports Basic (ID 20)
//!   device A            Basic                   -> Basic, Basic (20)
//!   device B            move local 20 aside     -> Basic, Basic (20)
//!
//! The visible table alone would give each device's local import first
//! choice. The shadow holds the last confirmed name under a local edit.
//! Only confirmed names reserve a spelling for later packets.

use rusqlite::{params, Connection, Error::InvalidQuery, OptionalExtension, Result};
use serde_json::Value;

// Every device must reserve names against the same confirmed prefix of the
// log. A local rename/create can obscure that prefix in the working table.
fn reserved(table: &str, db: &Connection, name: &str, id: i64) -> Result<bool> {
    db.query_row(
        &format!(
            "SELECT EXISTS(
           SELECT 1 FROM {table} d WHERE d.name=?1 AND d.id!=?2
             AND NOT EXISTS(SELECT 1 FROM orbit_shadow WHERE kind='{table}' AND k=json_array(d.id))
           UNION ALL
           SELECT 1 FROM orbit_shadow WHERE kind='{table}'
             AND json_extract(confirmed,'$[1]')=?1 COLLATE unicase AND k!=json_array(?2)
        )"
        ),
        params![name, id],
        |row| row.get(0),
    )
}

fn alternate(table: &str, db: &Connection, name: &str, id: i64, temporary: bool) -> Result<String> {
    let mut i = 1;
    loop {
        let candidate = if i == 1 {
            format!("{name} ({id})")
        } else {
            format!("{name} ({id}-{i})")
        };
        let taken = if temporary {
            db.query_row(
                &format!("SELECT EXISTS(SELECT 1 FROM {table} WHERE name=?1)"),
                [&candidate],
                |row| row.get(0),
            )?
        } else {
            reserved(table, db, &candidate, id)?
        };
        if !taken {
            return Ok(candidate);
        }
        i += 1;
    }
}

pub(super) fn resolve(
    kind: &str,
    db: &Connection,
    before: &Value,
    value: &mut Value,
    publish: bool,
    changed: &mut Vec<String>,
) -> Result<()> {
    // Only these two tables have this unique constraint and [id, name]
    // row prefix. Never interpolate a table identifier from the packet.
    let table = match kind {
        "decks" => "decks",
        "notetypes" => "notetypes",
        _ => return Ok(()),
    };
    if value.is_null() {
        return Ok(());
    }
    let id = value[0].as_i64().ok_or(InvalidQuery)?;
    if before[1] != value[1] {
        let name = value[1].as_str().ok_or(InvalidQuery)?;
        if reserved(table, db, name, id)? {
            value[1] = alternate(table, db, name, id, false)?.into();
        }
    }
    if !publish {
        return Ok(());
    }
    // A newer, unsent local edit may still occupy the incoming name.
    // Move only that overlay aside. Its own echo will resolve against
    // confirmed names, so packet order alone chooses the final spelling.
    let name = value[1].as_str().ok_or(InvalidQuery)?;
    let occupant: Option<(i64, String)> = db
        .query_row(
            &format!(
                "SELECT id,name FROM {table} WHERE name=?1 AND id!=?2 AND EXISTS(
            SELECT 1 FROM orbit_shadow WHERE kind='{table}' AND k=json_array({table}.id))"
            ),
            params![name, id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    if let Some((other, local)) = occupant {
        let temporary = alternate(table, db, &local, other, true)?;
        db.execute(
            &format!("UPDATE {table} SET name=?1 WHERE id=?2"),
            params![temporary, other],
        )?;
        changed.push(format!("{table}:[{other}]"));
    }
    Ok(())
}
