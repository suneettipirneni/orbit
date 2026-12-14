//! Inbound operations and the cursor commit together. A crash can leave
//! either side of a packet boundary durable, never half a review.
use super::{
    conflicts, decks, fragments, merge,
    packet::{decrypt, Packet},
    versions,
};
use rusqlite::{params, Connection, Error::InvalidQuery, OptionalExtension, Result};
use serde_json::{json, Value};

// Each dirty key has a confirmed base and a count of outstanding local writes.
// Fold the server prefix against this base. Retain the user's working copy
// until its last echo. A clean echo does not invalidate Anki's undo stack.
pub(super) fn apply(
    db: &Connection,
    cursor: i64,
    packet: Packet,
    verdict: Option<versions::Verdict>,
) -> Result<(Value, bool)> {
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
    let wire_id = packet.id.clone();
    tx.execute(
        "INSERT INTO orbit_received VALUES(?1,?2)",
        params![wire_id, cursor],
    )?;
    let Some(packet) = fragments::receive(&tx, packet)? else {
        if !matches!(
            verdict,
            Some(versions::Verdict::Staged | versions::Verdict::Legacy)
        ) {
            return Err(InvalidQuery);
        }
        tx.execute("UPDATE orbit_stream SET cursor=?1", [cursor])?;
        tx.commit()?;
        return Ok((json!({"changed":[]}), false));
    };
    // The transport receipt deduplicates a retried page. The original ID
    // identifies the decision, conflict or grade across all replicas.
    if packet.id != wire_id {
        tx.execute(
            "INSERT INTO orbit_received VALUES(?1,?2)",
            params![packet.id, cursor],
        )?;
    }
    let changes = decrypt(&tx, &packet)?;
    let rejected = versions::confirm(&tx, &packet.id, &packet.body, &changes, verdict)?;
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
    let decision = changes
        .iter()
        .any(|change| change.table == "orbit_resolutions");
    let mut plan = vec![];
    let mut conflict = rejected;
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
        // Decisions compare every pre-image. A later answer, edit or other
        // decision invalidates the entire attempt, never just one row.
        let merged = if rejected {
            None
        } else if decision {
            (base == change.before).then(|| change.after.clone())
        } else {
            merge::merge(change, &base, verdict == Some(versions::Verdict::Rebased))
        };
        conflict |= merged.is_none();
        plan.push((spec, k, live, base, merged, count));
    }
    // A conflict in one row preserves the entire operation as an alternative.
    // Applying just the revlog or just the schedule would corrupt review history.
    if conflict && !decision {
        tx.execute(
            "INSERT INTO orbit_conflicts VALUES(?1,?2,?3)",
            params![cursor, packet.id, packet.body],
        )?;
    }
    // A rejected decision leaves the original alternative open unless
    // another device resolved it first. Avoid recursive conflict records.
    if !conflict {
        if decision {
            tx.execute(
                "INSERT INTO orbit_decisions VALUES(?1,?2)",
                params![packet.id, packet.body],
            )?;
        } else {
            conflicts::remember(&tx, &changes, &packet)?;
        }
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
