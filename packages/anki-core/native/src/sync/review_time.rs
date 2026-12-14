//! The review log (revlog) uses a timestamp as a unique row key. Two
//! offline devices can choose exactly the same millisecond for unrelated
//! cards. That is a storage collision, even if both grades are valid.
//!
//! ```text
//! incoming order     original time       free row chosen
//! card A                  1000                 1000
//! card B                  1000                 1001  (if free)
//! ```
//!
//! Every replica sees that same order. Consult confirmed rows so a local
//! grade still awaiting its turn cannot cause a different choice. A later
//! undo of B must find its new row without erasing A.

use super::{
    review,
    rows::{Change, Table},
};
use rusqlite::{params, Connection, Error::InvalidQuery, OptionalExtension, Result};
use serde_json::Value;

// The owner asks just before AnswerCard, without yielding between calls.
// Anki's collision fallback picks max(id) + 1, which could be tomorrow if
// a peer's clock is fast. Seek directly to now and skip only occupied
// milliseconds. Simultaneous offline writes still reconcile in server order.
pub fn local_stamp(db: &Connection, mut stamp: i64) -> Result<i64> {
    let mut query = db.prepare_cached("SELECT id FROM revlog WHERE id >= ? ORDER BY id")?;
    let mut rows = query.query([stamp])?;
    while let Some(row) = rows.next()? {
        if row.get::<_, i64>(0)? != stamp {
            break;
        }
        stamp = stamp.checked_add(1).ok_or(InvalidQuery)?;
    }
    Ok(stamp)
}

pub fn install(db: &Connection) -> Result<()> {
    db.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS orbit_review_slots(
            op TEXT PRIMARY KEY, original INTEGER NOT NULL, cid INTEGER NOT NULL,
            stamp INTEGER NOT NULL, held_by TEXT UNIQUE
        ) WITHOUT ROWID;
        CREATE INDEX IF NOT EXISTS orbit_original_review ON orbit_review_slots(cid,original);",
    )
}

// Preserve the old all-or-nothing rules for imports, history rewrites
// and explicit conflict resolutions. These carry multiple row identities.
pub fn eligible(changes: &[Change]) -> bool {
    let mut logs = changes.iter().filter(|c| c.table == "revlog");
    let Some(log) = logs.next() else { return false };
    let row = if log.before.is_null() {
        &log.after
    } else {
        &log.before
    };
    logs.next().is_none()
        && log.before.is_null() != log.after.is_null()
        && matches!(row[3].as_i64(), Some(1..=4))
        && !changes.iter().any(|c| c.table == "orbit_resolutions")
        && changes.iter().any(|c| {
            c.table == "cards"
                && c.key[0] == row[1]
                && c.before.is_array()
                && c.after.is_array()
                && review::changed_schedule(&c.before, &c.after)
        })
}

fn confirmed(db: &Connection, table: &Table, stamp: i64) -> Result<Value> {
    let key = format!("[{stamp}]");
    let shadow: Option<String> = db
        .prepare_cached("SELECT confirmed FROM orbit_shadow WHERE kind='revlog' AND k=?1")?
        .query_row([&key], |r| r.get(0))
        .optional()?;
    match shadow {
        Some(data) => serde_json::from_str(&data).map_err(|_| InvalidQuery),
        None => table.read(db, &key),
    }
}

pub struct Placement {
    original: i64,
    stamp: i64,
    value: Value,
}

pub fn plan(db: &Connection, change: &Change) -> Result<Option<Placement>> {
    let table = change.spec()?;
    let original = change.key[0].as_i64().ok_or(InvalidQuery)?;
    if change.before.is_null() {
        let mut stamp = original;
        loop {
            stamp = stamp.checked_add(1).ok_or(InvalidQuery)?;
            if confirmed(db, table, stamp)?.is_null() {
                let mut value = change.after.clone();
                value[0] = stamp.into();
                return Ok(Some(Placement {
                    original,
                    stamp,
                    value,
                }));
            }
        }
    }
    // Offline undo still names the original row. Require the complete
    // before-image at a known offset. Never delete a neighbor by time alone.
    let cid = change.before[1].as_i64().ok_or(InvalidQuery)?;
    let mut lookup = db.prepare_cached(
        "SELECT DISTINCT stamp FROM orbit_review_slots WHERE original=?1 AND cid=?2",
    )?;
    let mut rows = lookup.query(params![original, cid])?;
    let mut matched = None;
    while let Some(row) = rows.next()? {
        let stamp: i64 = row.get(0)?;
        let mut expected = change.before.clone();
        expected[0] = stamp.into();
        if confirmed(db, table, stamp)? == expected {
            if matched.is_some() {
                return Ok(None);
            }
            matched = Some(Placement {
                original,
                stamp,
                value: Value::Null,
            });
        }
    }
    Ok(matched)
}

impl Placement {
    pub fn publish(
        self,
        db: &Connection,
        table: &Table,
        op: &str,
        pending: bool,
        changed: &mut Vec<String>,
    ) -> Result<()> {
        let key = format!("[{}]", self.stamp);
        if !self.value.is_null() {
            let hold = pending.then(|| format!("[{}]", self.original));
            db.prepare_cached("INSERT INTO orbit_review_slots VALUES(?1,?2,?3,?4,?5)")?
                .execute(params![
                    op,
                    self.original,
                    self.value[1].as_i64(),
                    self.stamp,
                    hold
                ])?;
            if pending {
                // The user already undid this grade offline. Keep the
                // displaced row hidden until its next local echo arrives.
                db.prepare_cached(
                    "INSERT INTO orbit_shadow VALUES('revlog',?1,?2,1)
                     ON CONFLICT(kind,k) DO UPDATE SET confirmed=excluded.confirmed,pending=pending+1"
                )?.execute(params![key, self.value.to_string()])?;
                return Ok(());
            }
        }
        if db
            .prepare_cached("UPDATE orbit_shadow SET confirmed=?2 WHERE kind='revlog' AND k=?1")?
            .execute(params![key, self.value.to_string()])?
            == 0
        {
            table.write(db, &key, &self.value)?;
            changed.push(table.invalidation(&key));
        }
        Ok(())
    }
}

// Drop just our hold. The destination can itself be occupied by another
// local answer. Its shadow remains until that answer is acknowledged.
pub fn release(
    db: &Connection,
    table: &Table,
    source: &str,
    changed: &mut Vec<String>,
) -> Result<()> {
    let stamp: Option<i64> = db
        .prepare_cached(
            "UPDATE orbit_review_slots SET held_by=NULL WHERE held_by=?1 RETURNING stamp",
        )?
        .query_row([source], |r| r.get(0))
        .optional()?;
    let Some(stamp) = stamp else { return Ok(()) };
    let key = format!("[{stamp}]");
    let pending: i64 = db.prepare_cached(
        "UPDATE orbit_shadow SET pending=pending-1 WHERE kind='revlog' AND k=?1 RETURNING pending"
    )?.query_row([&key], |r| r.get(0))?;
    if pending == 0 {
        let value = confirmed(db, table, stamp)?;
        db.execute(
            "DELETE FROM orbit_shadow WHERE kind='revlog' AND k=?1",
            [&key],
        )?;
        if value != table.read(db, &key)? {
            table.write(db, &key, &value)?;
            changed.push(table.invalidation(&key));
        }
    }
    Ok(())
}
