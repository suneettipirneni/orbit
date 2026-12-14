//! Outbound changes are part of Anki's savepoint. Returning an error here
//! rolls the user's edit back too, so no successful grade can miss the outbox.
use super::{
    packet::{seal, Packet},
    rows::{Change, TABLES},
    status,
};
use rusqlite::{params, Connection, Error::InvalidQuery, Result};
use serde_json::{json, Value};

// Triggers save the first preimage of each touched row. Read final values
// only once at commit to coalesce repeated edits and discard no-ops.
pub(super) fn capture(db: &Connection) -> Result<()> {
    let mut changed = vec![];
    let mut stmt = db.prepare_cached("SELECT kind,k,prior FROM orbit_touched ORDER BY rowid")?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let table: String = row.get(0)?;
        let k: String = row.get(1)?;
        let prior: Option<String> = row.get(2)?;
        let before: Value =
            serde_json::from_str(prior.as_deref().unwrap_or("null")).map_err(|_| InvalidQuery)?;
        let after = TABLES
            .iter()
            .find(|t| t.name == table)
            .ok_or(InvalidQuery)?
            .read(db, &k)?;
        if before == after {
            continue;
        }
        let key: Value = serde_json::from_str(&k).map_err(|_| InvalidQuery)?;
        db.prepare_cached(
            "INSERT INTO orbit_shadow VALUES(?1,?2,?3,1)
            ON CONFLICT(kind,k) DO UPDATE SET pending=pending+1",
        )?
        .execute(params![table, key.to_string(), before.to_string()])?;
        changed.push(Change {
            table,
            key,
            before,
            after,
        });
    }
    drop(rows);
    db.execute("DELETE FROM orbit_touched", [])?;
    if changed.is_empty() {
        return Ok(());
    }
    let packet = seal(db, &changed)?;
    db.execute(
        "INSERT INTO orbit_outbox(id,body) VALUES(?1,?2)",
        params![packet.id, packet.body],
    )?;
    Ok(())
}

// Always include the oldest operation, even if it exceeds the page target.
// An operation is indivisible because a grade spans several dependent rows.
pub(super) fn pending(db: &Connection) -> Result<Value> {
    let mut stmt = db.prepare_cached("SELECT id,body FROM orbit_outbox ORDER BY seq LIMIT 64")?;
    let mut batch = vec![];
    let mut bytes = 0;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let body: String = row.get(1)?;
        if !batch.is_empty() && bytes + body.len() > 256 * 1024 {
            break;
        }
        bytes += body.len();
        batch.push(Packet {
            id: row.get(0)?,
            body,
        });
    }
    Ok(json!({"packets":batch,"cursor":status(db)?["cursor"]}))
}
