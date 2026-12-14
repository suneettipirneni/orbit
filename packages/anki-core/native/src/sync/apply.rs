//! Inbound operations and the cursor commit together. A crash can leave
//! either side of a packet boundary durable, never half a review.
use super::{
    decks, merge,
    packet::{decrypt, Packet},
};
use rusqlite::{params, Connection, Error::InvalidQuery, OptionalExtension, Result};
use serde_json::{json, Value};

pub(super) fn conflicts(db: &Connection) -> Result<Value> {
    let mut stmt = db.prepare_cached(
        "SELECT cursor,id,body FROM orbit_conflicts ORDER BY cursor DESC LIMIT 50",
    )?;
    let mut entries = vec![];
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let packet = Packet {
            id: row.get(1)?,
            body: row.get(2)?,
        };
        entries.push(
            json!({"cursor":row.get::<_,i64>(0)?,"id":packet.id,"changes":decrypt(db,&packet)?}),
        );
    }
    Ok(json!({"entries":entries}))
}

// Each dirty key has a confirmed base and a count of outstanding local writes.
// Fold the server prefix against this base. Retain the user's working copy
// until its last echo. A clean echo does not invalidate Anki's undo stack.
pub(super) fn apply(db: &Connection, cursor: i64, packet: Packet) -> Result<(Value, bool)> {
    let tx = db.unchecked_transaction()?;
    let previous: i64 = tx.query_row("SELECT cursor FROM orbit_stream", [], |r| r.get(0))?;
    if cursor <= previous {
        let seen: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM orbit_received WHERE id=?1 AND cursor=?2)",
            params![packet.id, cursor],
            |r| r.get(0),
        )?;
        if !seen {
            return Err(InvalidQuery);
        }
        return Ok((json!({"changed":[]}), false));
    }
    if cursor != previous + 1 {
        return Err(InvalidQuery);
    }
    let changes = decrypt(&tx, &packet)?;
    tx.execute(
        "INSERT INTO orbit_received VALUES(?1,?2)",
        params![packet.id, cursor],
    )?;
    // Only the oldest pending packet can be acknowledged. A reordered
    // echo would decrement the wrong shadow count and expose stale rows.
    let own = tx.execute(
        "DELETE FROM orbit_outbox WHERE id=?1 AND body=?2
         AND seq=(SELECT min(seq) FROM orbit_outbox)",
        params![packet.id, packet.body],
    )? == 1;
    if !own
        && tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM orbit_outbox WHERE id=?1)",
            [&packet.id],
            |r| r.get::<_, bool>(0),
        )?
    {
        return Err(InvalidQuery);
    }
    let mut plan = vec![];
    let mut conflict = false;
    for change in &changes {
        let spec = change.spec()?;
        let k = change.key.to_string();
        let live = spec.read(&tx, &k)?;
        let shadow: Option<(String, i64)> = tx
            .query_row(
                "SELECT confirmed,pending FROM orbit_shadow WHERE kind=?1 AND k=?2",
                params![spec.name, k],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        let (base, count) = match shadow {
            Some((value, count)) => (
                serde_json::from_str(&value).map_err(|_| InvalidQuery)?,
                count,
            ),
            None if own => return Err(InvalidQuery),
            None => (live.clone(), 0),
        };
        let merged = merge::merge(change, &base);
        conflict |= merged.is_none();
        plan.push((spec, k, live, base, merged, count));
    }
    // A conflict in one row preserves the entire operation as an alternative.
    // Applying just the revlog or just the schedule would corrupt review history.
    if conflict {
        tx.execute(
            "INSERT INTO orbit_conflicts VALUES(?1,?2,?3)",
            params![cursor, packet.id, packet.body],
        )?;
    }
    let mut changed = vec![];
    tx.execute("UPDATE orbit_local SET enabled=0", [])?;
    for (spec, k, live, base, merged, count) in plan {
        let mut value = if conflict {
            base.clone()
        } else {
            merged.ok_or(InvalidQuery)?
        };
        let publish = count <= i64::from(own);
        if spec.name == "decks" && (value[1] != base[1] || value[1] != live[1]) {
            decks::resolve(&tx, &base, &mut value, publish, &mut changed)?;
        }
        if !publish {
            tx.execute(
                "UPDATE orbit_shadow SET confirmed=?3,pending=?4 WHERE kind=?1 AND k=?2",
                params![spec.name, k, value.to_string(), count - i64::from(own)],
            )?;
        } else {
            if own {
                tx.execute(
                    "DELETE FROM orbit_shadow WHERE kind=?1 AND k=?2",
                    params![spec.name, k],
                )?;
            }
            if value != live {
                spec.write(&tx, &k, &value)?;
                changed.push(format!("{}:{}", spec.name, k));
            }
        }
    }
    if !changed.is_empty() {
        tx.execute(
            "UPDATE col SET mod=max(mod+1,CAST(unixepoch('subsec')*1000 AS INTEGER))",
            [],
        )?;
    }
    tx.execute("UPDATE orbit_local SET enabled=1", [])?;
    tx.execute("UPDATE orbit_stream SET cursor=?1", [cursor])?;
    tx.commit()?;
    Ok((
        json!({"changed":changed,"conflict":conflict}),
        !changed.is_empty(),
    ))
}
