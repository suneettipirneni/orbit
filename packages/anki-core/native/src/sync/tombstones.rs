//! A device can stop replay after a deletion, before its queued answers
//! are rejected. Remove those provisional contributions at the same
//! commit boundary as the card. Only ordered echoes may retire packets.
use super::{
    fragments,
    packet::{self, Packet},
    review,
    rows::Change,
    versions,
};
use rusqlite::{params, Connection, Error::InvalidQuery, OptionalExtension, Result};
use serde_json::Value;

pub(super) fn retire_grades(db: &Connection, card: &str, changed: &mut Vec<String>) -> Result<()> {
    let secret = packet::secret(db)?;
    let schedule = versions::schedule_resource(&secret, card);
    // The proposal index includes imports. Don't decode a whole bulk
    // operation here. Its own ordered echo reconciles those rows together.
    let mut query = db.prepare_cached(
        "SELECT o.id,o.body FROM orbit_proposals p JOIN orbit_outbox o ON o.id=p.op
         WHERE p.resource=?1 AND octet_length(o.body)<=?2 ORDER BY p.seq DESC",
    )?;
    let mut rows = query.query(params![schedule, fragments::SIZE])?;
    while let Some(row) = rows.next()? {
        let packet = Packet {
            id: row.get(0)?,
            body: row.get(1)?,
        };
        let payload = packet::open(&secret, &packet)?;
        if !payload.projected {
            continue;
        }
        let Some(log) = payload
            .changes
            .iter()
            .find(|c| c.table == "revlog" && c.before.is_null())
        else {
            continue;
        };
        // Sibling burial can reserve multiple schedules in one answer.
        if format!("[{}]", log.after[1]) != card || !withdraw(db, log, changed)? {
            continue;
        }
        for deck in payload.changes.iter().filter(|c| c.table == "decks") {
            subtract(db, deck, changed)?;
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

// Only undo this grade's contribution. Preserve other pending study,
// deck changes and study-day rollover. The confirmed base stays intact.
fn subtract(db: &Connection, deck: &Change, changed: &mut Vec<String>) -> Result<()> {
    let spec = deck.spec()?;
    let key = deck.key.to_string();
    let mut live = spec.read(db, &key)?;
    if live.is_null() {
        return Ok(());
    }
    let common =
        review::deck_progress(&deck.after[4], &deck.before[4], &live[4]).ok_or(InvalidQuery)?;
    if common != live[4] {
        live[4] = common;
        spec.write(db, &key, &live)?;
        changed.push(spec.invalidation(&key));
    }
    Ok(())
}
