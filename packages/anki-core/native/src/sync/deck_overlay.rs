//! A crash can split a winning change from a stale local echo. Keep the
//! deck visible for as long as local cards need it, without changing the
//! confirmed deletion or letting later references pass its generation.
//!
//! The working deck list is what local code can open right now. It can
//! temporarily differ from what the server has confirmed. For example,
//! a pending addition still needs a valid deck while its verdict travels
//! back. Hold that deck for as long as local references require it, then
//! release the hold. This does not reopen the deck for new server writes.

use super::{decks, packet, rows::TABLES, versions::containers};
use rusqlite::{params, Connection, Error::InvalidQuery, OptionalExtension, Result};
use serde_json::Value;

// The deletion won. Keep one extra reference in the existing shadow
// until all proposals targeting this deck have received decisions.
pub fn hold(db: &Connection, key: &str, live: &Value) -> Result<bool> {
    let id = live[0].as_i64().ok_or(InvalidQuery)?;
    let members = format!("m:{}", containers::resource(&packet::secret(db)?, id));
    if !db
        .prepare_cached("SELECT 1 FROM orbit_proposals WHERE resource=?1")?
        .exists([&members])?
    {
        return Ok(false);
    }
    db.execute(
        "INSERT INTO orbit_shadow VALUES('deckHold',?1,?2,1)",
        params![key, members],
    )?;
    db.execute(
        "INSERT INTO orbit_shadow VALUES('decks',?1,'null',1)",
        [key],
    )?;
    Ok(true)
}

fn release(db: &Connection, key: &str) -> Result<bool> {
    let released = db
        .prepare_cached(
            "DELETE FROM orbit_shadow WHERE kind='deckHold' AND k=?1
         AND NOT EXISTS(SELECT 1 FROM orbit_proposals WHERE resource=orbit_shadow.confirmed)",
        )?
        .execute([key])?;
    if released == 0 {
        return Ok(false);
    }
    let pending:i64=db.prepare_cached(
        "UPDATE orbit_shadow SET pending=pending-1 WHERE kind='decks' AND k=?1 RETURNING pending"
    )?.query_row([key],|r|r.get(0))?;
    Ok(pending == 0)
}

// The addition won. A pending deletion may be hiding the confirmed
// deck. Publish it together with the new card, even on the bulk path.
// Its pending deletion still retires only on its own ordered echo.
pub fn finish(
    db: &Connection,
    ids: &[i64],
    own: bool,
    accepted: bool,
    changed: &mut Vec<String>,
) -> Result<()> {
    let spec = TABLES
        .iter()
        .find(|t| t.name == "decks")
        .ok_or(InvalidQuery)?;
    for id in ids {
        let key = format!("[{id}]");
        let flush = own && release(db, &key)?;
        // A local creation can already have a later removal queued.
        // Its own receipt must not undo that optimistic removal.
        if !flush && (own || !accepted) {
            continue;
        }
        let shadow: Option<String> = db
            .prepare_cached("SELECT confirmed FROM orbit_shadow WHERE kind='decks' AND k=?1")?
            .query_row([&key], |r| r.get(0))
            .optional()?;
        let Some(data) = shadow else { continue };
        let live = spec.read(db, &key)?;
        if flush {
            db.execute(
                "DELETE FROM orbit_shadow WHERE kind='decks' AND k=?1",
                [&key],
            )?;
        } else if !live.is_null() {
            continue;
        }
        let mut value: Value = serde_json::from_str(&data).map_err(|_| InvalidQuery)?;
        if value != live {
            let confirmed = value.clone();
            decks::resolve(db, &confirmed, &mut value, true, changed)?;
            spec.write(db, &key, &value)?;
            changed.push(spec.invalidation(&key));
        }
    }
    Ok(())
}
