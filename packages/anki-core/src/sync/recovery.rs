//! Rebuild a closed replica on top of a verified, newer snapshot.
//!
//!     stranded.sqlite           staged collection            relay
//!       outbox A  ---------> already received A              |
//!              B  ---------> send original bytes ----------> decide B
//!                                apply as remote <-----------+
//!              C  ---------> send only after B is durable
//!
//! Both files are disposable copies. Never attach the live collection.
//! In particular, never put B in the staged outbox. Normal replay would
//! then assume its optimistic edit was already visible in this database.
//! The clean snapshot needs to apply the decision like any other peer.

use super::{fragments, outbox, packet::Packet};
use crate::checkpoint::{extend, Stream};
use rusqlite::{Connection, Error::InvalidQuery, OptionalExtension, Result};
use serde_json::{json, Value};
use std::path::Path;

// A digest at a later cursor cannot prove which prefix the device saw.
// Recompute its own receipt and compare both sets of (cursor, ID) pairs.
// A final fragment contributes two IDs, sorted as in checkpoint.rs.
fn verify(db: &Connection) -> Result<()> {
    let mut stmt = db.prepare(
        "SELECT cursor,group_concat(id,'' ORDER BY id) FROM stranded.orbit_received
         GROUP BY cursor ORDER BY cursor",
    )?;
    let mut rows = stmt.query([])?;
    let mut cursor = 0_i64;
    let mut digest = vec![0; 32];
    while let Some(row) = rows.next()? {
        cursor += 1;
        let ids: String = row.get(1)?;
        if row.get::<_, i64>(0)? != cursor
            || !matches!(ids.len(), 24 | 48)
            || !ids
                .bytes()
                .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
        {
            return Err(InvalidQuery);
        }
        digest = extend(&digest, &ids);
    }
    db.query_row(
        "SELECT 1 FROM stranded.orbit_checkpoint WHERE singleton=1 AND cursor=? AND digest=?",
        rusqlite::params![cursor, digest],
        |_| Ok(()),
    )
}

pub(super) fn begin(db: &Connection) -> Result<Value, String> {
    // The bridge accepts no arbitrary attachment path. The host places
    // a closed SQLite backup next to the verified staging database.
    let path =
        Path::new(db.path().ok_or("Missing database path.")?).with_file_name("stranded.sqlite");
    if !path.symlink_metadata().is_ok_and(|m| m.is_file())
        || outbox::has_pending(db).map_err(|e| e.to_string())?
    {
        return Err("Expected a recovery copy and clean snapshot.".into());
    }
    db.execute(
        "ATTACH DATABASE ? AS stranded",
        [path.to_str().ok_or("Invalid recovery path.")?],
    )
    .map_err(|e| e.to_string())?;
    verify(db).map_err(|_| "Damaged local sync checkpoint.")?;
    db.query_row(
        "SELECT 1 FROM stranded.orbit_stream s JOIN main.orbit_stream m ON s.identity=m.identity
         JOIN stranded.orbit_checkpoint c ON c.cursor=s.cursor
         WHERE s.cursor<=m.cursor AND s.cursor>=0
           AND NOT EXISTS (SELECT id,cursor FROM stranded.orbit_received
                           EXCEPT SELECT id,cursor FROM main.orbit_received WHERE cursor<=s.cursor)
           AND NOT EXISTS (SELECT id,cursor FROM main.orbit_received WHERE cursor<=s.cursor
                           EXCEPT SELECT id,cursor FROM stranded.orbit_received)",
        [],
        |_| Ok(()),
    )
    .map_err(|_| "The original collection and snapshot have different histories.")?;
    db.execute_batch(
        "CREATE TEMP TABLE recovery_queue(seq INTEGER PRIMARY KEY,id TEXT UNIQUE NOT NULL);
         INSERT INTO recovery_queue SELECT seq,id FROM stranded.orbit_outbox;",
    )
    .map_err(|e| e.to_string())?;
    Ok(json!({}))
}

// Only retire the head once its logical ID appears in the staged log.
// A retained conflict is a final decision too. A lost response simply
// causes the same operation ID to be offered again.
fn head(db: &Connection) -> Result<Option<i64>> {
    loop {
        let next = db
            .query_row(
                "SELECT seq,EXISTS(SELECT 1 FROM main.orbit_received r WHERE r.id=q.id)
             FROM temp.recovery_queue q ORDER BY seq LIMIT 1",
                [],
                |r| Ok((r.get::<_, i64>(0)?, r.get::<_, bool>(1)?)),
            )
            .optional()?;
        match next {
            Some((seq, true)) => {
                db.execute("DELETE FROM temp.recovery_queue WHERE seq=?", [seq])?;
            }
            _ => return Ok(next.map(|(seq, _)| seq)),
        }
    }
}

pub(super) fn pending(db: &Connection) -> Result<Value> {
    let mut packets = vec![];
    if let Some(seq) = head(db)? {
        // For a large import only read its next range. Fragment progress
        // belongs to the snapshot, while the original bytes stay in the copy.
        let (id, body): (String, Option<String>) = db.query_row(
            "SELECT o.id,CASE WHEN octet_length(o.body)<=? THEN o.body END
             FROM stranded.orbit_outbox o JOIN temp.recovery_queue q USING(seq,id) WHERE o.seq=?",
            rusqlite::params![fragments::SIZE, seq],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        packets.push(match body {
            Some(body) => Packet { id, body },
            None => fragments::next(db, "stranded", seq, id)?,
        });
    }
    let (cursor, checkpoint) = Stream::Collection.current(db)?;
    Ok(json!({"packets":packets,"cursor":cursor,"checkpoint":checkpoint}))
}

pub(super) fn finish(db: &Connection) -> Result<Value> {
    if head(db)?.is_some() || outbox::has_pending(db)? {
        return Err(InvalidQuery);
    }
    // Retry tickets and media jobs are local bookkeeping. Restore them
    // together only after every ordered operation has a durable result.
    let tx = db.unchecked_transaction()?;
    // The closed copy never ran the normal upgrade on open. Older jobs
    // have no timestamp. Omit that column so SQLite stores NULL (unknown
    // age) without assigning today's date to a possibly months-old save.
    let timed: bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM pragma_table_info('orbit_media_jobs','stranded')
                       WHERE name='queued_at')",
        [],
        |row| row.get(0),
    )?;
    let jobs = if timed {
        "seq,id,name,hash,size,pack,offset,queued_at"
    } else {
        "seq,id,name,hash,size,pack,offset"
    };
    // Compare by column name across versions. EXCEPT skips an identical
    // receipt, while a reused ID with different contents fails the insert
    // and rolls back the entire handoff.
    for (table, columns) in [
        ("orbit_grade_commands", "ticket,stamp,cid,rating,step,op"),
        ("orbit_edit_commands", "ticket,kind,fingerprint,path"),
        ("orbit_set_imports", "source"),
        ("orbit_media_jobs", jobs),
    ] {
        tx.execute(
            &format!(
                "INSERT INTO main.{table} ({columns})
                 SELECT {columns} FROM stranded.{table}
                 EXCEPT SELECT {columns} FROM main.{table}"
            ),
            [],
        )?;
    }
    tx.execute("DROP TABLE temp.recovery_queue", [])?;
    // The seed was checked before replay. A clean queue proves that the
    // relay decided every operation, but says nothing about the resulting
    // SQLite file. Check the staged collection (main) before committing
    // the handoff so a failure also restores the temporary recovery queue.
    let result: String = tx.query_row("PRAGMA main.quick_check(1)", [], |row| row.get(0))?;
    if result != "ok" {
        return Err(InvalidQuery);
    }
    tx.commit()?;
    db.execute("DETACH DATABASE stranded", [])?;
    Ok(json!({}))
}
