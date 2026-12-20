//! A device can stop replay after a deletion, before its queued answers
//! are rejected. Remove those provisional contributions at the same
//! commit boundary as the card. Only ordered echoes may retire packets.
//!
//! A tombstone is a deletion that must still be remembered. Consider a
//! phone that answered a card while the Mac removed it.
//!
//! ```text
//! phone                           server order
//! answer locally (+1)             41 delete card
//! replay 41, withdraw the +1      42 reject answer
//! replay 42, retire queued answer
//! ```
//!
//! If the app closes after 41, it must reopen with neither an orphaned
//! answer nor an inflated count. At 42 it must avoid subtracting twice.

use super::{
    fragments,
    packet::{self, Packet},
    review_contribution::Contribution,
    rows::Change,
    versions,
};
use rusqlite::{params, Connection, Error::InvalidQuery, OptionalExtension, Result};
use serde_json::Value;

pub(super) fn retire_grades(db: &Connection, card: &str, changed: &mut Vec<String>) -> Result<()> {
    let secret = packet::secret(db)?;
    let schedule = versions::schedule_resource(&secret, card);
    // SQLite can read the size without loading overflow pages. Only
    // small operations need decryption here. Large imports have no
    // contribution and are never materialized during a deletion.
    let mut query = db.prepare_cached(
        "SELECT o.id, CASE WHEN octet_length(o.body)<=?2 THEN o.body END, g.contribution
         FROM orbit_proposals p JOIN orbit_outbox o ON o.id=p.op
         LEFT JOIN orbit_large_reviews g ON g.op=p.op
         WHERE p.resource=?1 ORDER BY p.seq DESC",
    )?;
    let mut rows = query.query(params![schedule, fragments::SIZE])?;
    while let Some(row) = rows.next()? {
        let grade = if let Some(body) = row.get::<_, Option<String>>(1)? {
            let packet = Packet {
                id: row.get(0)?,
                body,
            };
            let payload = packet::open(&secret, &packet)?;
            if !payload.projected {
                continue;
            }
            let Some(grade) = Contribution::from_projected(&payload.changes)? else {
                continue;
            };
            grade
        } else if let Some(data) = row.get::<_, Option<Vec<u8>>>(2)? {
            serde_json::from_slice(&data).map_err(|_| InvalidQuery)?
        } else {
            continue;
        };
        // Sibling burial can reserve multiple schedules in one answer.
        if format!("[{}]", grade.log.after[1]) == card && withdraw(db, &grade.log, changed)? {
            grade.subtract(db, changed)?;
        }
    }
    Ok(())
}

// Match the complete working row. An offline undo may already have
// removed it, or another grade may now occupy that millisecond.
fn withdraw(db: &Connection, log: &Change, changed: &mut Vec<String>) -> Result<bool> {
    let spec = log.spec()?;
    let key = log.key.to_string();
    if spec.read(db, &key)? != log.after {
        return Ok(false);
    }
    let confirmed: Option<String> = db
        .prepare_cached("SELECT confirmed FROM orbit_shadow WHERE kind='revlog' AND k=?1")?
        .query_row([&key], |r| r.get(0))
        .optional()?;
    let Some(confirmed) = confirmed else {
        return Ok(false);
    };
    let value: Value = serde_json::from_str(&confirmed).map_err(|_| InvalidQuery)?;
    if value == log.after {
        return Ok(false);
    }
    // A confirmed grade on another card can be hidden under this log.
    // Reveal that exact row and keep its pending count for its own echo.
    spec.write(db, &key, &value)?;
    changed.push(spec.invalidation(&key));
    Ok(true)
}
