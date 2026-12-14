//! Anki requires case-insensitive unique deck paths. Two offline creates
//! can choose the same name even though their deck and card IDs differ.
//!
//! A deck's ID tells us which deck it is. Its path tells us what to show.
//! If both devices independently create "Science", changing the IDs would
//! break the cards that already point at them. Resolve only the paths.
//!
//! ```text
//! confirmed names + next accepted ID -> permanent display path
//! unconfirmed local name in the way  -> temporary move until its turn
//! ```
//!
//! Using the visible table alone would give each device's local deck first
//! choice, leaving the replicas with opposite answers after replay.

use rusqlite::{params, Connection, Error::InvalidQuery, OptionalExtension, Result};
use serde_json::Value;

// Every device must reserve names against the same confirmed prefix of the
// log. A local rename/create can obscure that prefix in the working table.
fn reserved(db: &Connection, name: &str, id: i64) -> Result<bool> {
    db.query_row(
        "SELECT EXISTS(
           SELECT 1 FROM decks d WHERE d.name=?1 AND d.id!=?2
             AND NOT EXISTS(SELECT 1 FROM orbit_shadow WHERE kind='decks' AND k=json_array(d.id))
           UNION ALL
           SELECT 1 FROM orbit_shadow WHERE kind='decks'
             AND json_extract(confirmed,'$[1]')=?1 COLLATE unicase AND k!=json_array(?2)
        )",
        params![name, id],
        |row| row.get(0),
    )
}

fn alternate(db: &Connection, name: &str, id: i64, temporary: bool) -> Result<String> {
    let mut i = 1;
    loop {
        let candidate = if i == 1 {
            format!("{name} ({id})")
        } else {
            format!("{name} ({id}-{i})")
        };
        let taken = if temporary {
            db.query_row(
                "SELECT EXISTS(SELECT 1 FROM decks WHERE name=?1)",
                [&candidate],
                |row| row.get(0),
            )?
        } else {
            reserved(db, &candidate, id)?
        };
        if !taken {
            return Ok(candidate);
        }
        i += 1;
    }
}

pub fn resolve(
    db: &Connection,
    before: &Value,
    value: &mut Value,
    publish: bool,
    changed: &mut Vec<String>,
) -> Result<()> {
    if value.is_null() {
        return Ok(());
    }
    let id = value[0].as_i64().ok_or(InvalidQuery)?;
    if before[1] != value[1] {
        let name = value[1].as_str().ok_or(InvalidQuery)?;
        if reserved(db, name, id)? {
            value[1] = alternate(db, name, id, false)?.into();
        }
    }
    if !publish {
        return Ok(());
    }
    // A newer, unsent local deck may still occupy the incoming path.
    // Move only that overlay aside. Its own echo will resolve against
    // confirmed names, so packet order alone chooses the final spelling.
    let name = value[1].as_str().ok_or(InvalidQuery)?;
    let occupant: Option<(i64, String)> = db
        .query_row(
            "SELECT id,name FROM decks WHERE name=?1 AND id!=?2 AND EXISTS(
            SELECT 1 FROM orbit_shadow WHERE kind='decks' AND k=json_array(decks.id))",
            params![name, id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    if let Some((other, local)) = occupant {
        let temporary = alternate(db, &local, other, true)?;
        db.execute(
            "UPDATE decks SET name=?1 WHERE id=?2",
            params![temporary, other],
        )?;
        changed.push(format!("decks:[{other}]"));
    }
    Ok(())
}
