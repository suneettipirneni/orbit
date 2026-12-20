//! Older CardStats reads persisted a missing last-review timestamp without
//! an outbox entry. One device can therefore have an extra "lrt" despite
//! sharing a confirmed schedule with its peers. Never relax the wire claims
//! or rewrite queued packets. Check this exception only during replay of
//! an accepted grade or comparison of two versions of the same turn.
//!
//! For example, one older device may have opened Card Stats and filled
//! in a value that can be calculated from history. Its peer may never have
//! opened that screen. Verify the extra value against the same confirmed
//! history both peers know before treating the schedules as equivalent.
//! Blindly ignoring that field could instead hide a real review.

use super::{apply::Decoded, rows::Change, versions::Verdict};
use rusqlite::{params, Connection, Result};
use serde_json::{Map, Value};
use std::borrow::Cow;

// Mirror Anki's storage/revlog/time_of_last_review.sql on the confirmed
// prefix. Pending local answers aren't evidence. A pending deletion can
// hide a real review, so include the shadow's confirmed rows as well.
// During restore we need the history just before the winning answer.
fn last_review(db: &Connection, cid: i64, exclude: Option<i64>) -> Result<i64> {
    db.prepare_cached(
        "SELECT coalesce(max(id)/1000,0) FROM (
            SELECT id FROM revlog r
            WHERE cid=?1 AND id IS NOT ?2 AND ease BETWEEN 1 AND 4
              AND (type!=3 OR factor!=0)
              AND NOT EXISTS(SELECT 1 FROM orbit_shadow
                WHERE kind='revlog' AND k=json_array(r.id))
            UNION ALL
            SELECT json_extract(confirmed,'$[0]') FROM orbit_shadow
            WHERE kind='revlog' AND confirmed!='null'
              AND json_extract(confirmed,'$[1]')=?1
              AND json_extract(confirmed,'$[0]') IS NOT ?2
              AND json_extract(confirmed,'$[3]') BETWEEN 1 AND 4
              AND (json_extract(confirmed,'$[8]')!=3 OR json_extract(confirmed,'$[6]')!=0)
        )",
    )?
    .query_row(params![cid, exclude], |row| row.get(0))
}

fn metadata(row: &Value) -> Option<Map<String, Value>> {
    match row[17].as_str()? {
        "" => Some(Map::new()),
        data => serde_json::from_str(data).ok(),
    }
}

// Require exactly one missing timestamp. Two different timestamps or any
// change to FSRS parameters, custom state or other fields is a real edit.
fn cached_time(a: &Value, b: &Value) -> Option<i64> {
    let (mut left, mut right) = (metadata(a)?, metadata(b)?);
    let time = match (left.remove("lrt"), right.remove("lrt")) {
        (Some(time), None) | (None, Some(time)) => time.as_i64()?,
        _ => return None,
    };
    (left == right).then_some(time)
}

fn verified(db: &Connection, a: &Value, b: &Value, exclude: Option<i64>) -> Result<bool> {
    let Some(cid) = a[0].as_i64() else {
        return Ok(false);
    };
    let Some(time) = cached_time(a, b) else {
        return Ok(false);
    };
    Ok(time == last_review(db, cid, exclude)?)
}

pub(super) fn for_merge<'a>(
    db: &Connection,
    decoded: &Decoded,
    change: &Change,
    current: &'a Value,
) -> Result<Cow<'a, Value>> {
    let before = &change.before;
    if !decoded.projected
        || decoded.claims.verdict != Verdict::Accepted
        || change.table != "cards"
        || !before.is_array()
        || !current.is_array()
        || !change.after.is_array()
        || current[17] == before[17]
        || before[17] == change.after[17]
        || !decoded.changes.iter().any(|log| {
            log.table == "revlog" && log.before.is_null() && log.after[1] == change.key[0]
        })
        || [0, 1, 3]
            .into_iter()
            .chain(6..=15)
            .any(|i| before[i] != current[i])
        || !verified(db, before, current, None)?
    {
        return Ok(Cow::Borrowed(current));
    }
    // Only align the comparison. Keep the real base available for rollback
    // and let the ordinary merge preserve independent flag and deck edits.
    let mut aligned = current.clone();
    aligned[17] = before[17].clone();
    Ok(Cow::Owned(aligned))
}

pub(super) fn same_predecessor(db: &Connection, a: &Value, b: &Value, winner: i64) -> Result<bool> {
    Ok((0..17).all(|i| a[i] == b[i]) && verified(db, a, b, Some(winner))?)
}
