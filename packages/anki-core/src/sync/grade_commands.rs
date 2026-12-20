//! A tap, a saved grade and a relay decision happen at different times.
//! The caller already has a random ticket for this showing of a card.
//! A local collection can answer retries while its temporary receipt
//! exists on this connection. Only paired collections persist proof
//! across restarts and send an operation to the relay as shown below.
//!
//! ```text
//! caller       ticket T -----> owner           <--- reply lost
//!                               |
//! SQLite      [ revlog + outbox P + receipt T -> P ] COMMIT
//!                               |
//! relay                         +-----> order P and echo its ID
//! ```
//!
//! P identifies an encrypted operation. Its outbox row disappears after
//! the echo. T stays local and identifies the original command even after
//! undo, a competing grade or a change to the physical history timestamp.
//! A receipt says "this tap committed once". Use reviewLog to ask whether
//! that answer still counts. Never use an old step to grant a new undo.

#[cfg(feature = "commit-probe")]
mod commit_probe;

use super::command_receipts::{Kind, Store};
use crate::Backend;
use anki::backend::orbit::Command;
use anki_proto::scheduler::CardAnswer;
use rusqlite::{params, Connection, Error::InvalidQuery, OptionalExtension, Result};
use serde_json::{json, Value};
use std::cell::Cell;

pub(super) fn install(db: &Connection) -> Result<()> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS orbit_grade_commands(
            ticket TEXT PRIMARY KEY, stamp INTEGER NOT NULL, cid INTEGER NOT NULL,
            rating INTEGER NOT NULL, step INTEGER NOT NULL, op TEXT NOT NULL
        ) WITHOUT ROWID;",
    )
}

pub(super) fn prepare(db: &Connection, now: i64) -> Result<Value> {
    let stamp = anki::revlog::orbit::local_stamp(db, now)?;
    Ok(json!({"stamp":stamp,"paired":db.table_exists(Some("temp"), "orbit_local")?}))
}

pub(super) fn lookup(db: &Connection, ticket: &str) -> Result<Option<Value>> {
    // Renderer sessions and iOS UUIDs use 128 bits. A scheduler used
    // directly by a Node caller issues a 256-bit ticket.
    if !matches!(ticket.len(), 32 | 64) || !ticket.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(InvalidQuery);
    }
    let store = Store::open(db, Kind::Grade)?;
    if !store.exists(db)? {
        return Ok(None);
    }
    db.prepare_cached(&format!(
        "SELECT stamp,cid,rating,step,op FROM {} WHERE ticket=?",
        store.table()
    ))?
    .query_row([ticket], |row| {
        let mut entry = json!({
            "id": row.get::<_,i64>(0)?,
            "cardId": row.get::<_,i64>(1)?,
            "rating": row.get::<_,i32>(2)?,
            "step": row.get::<_,usize>(3)?,
        });
        // Only an encrypted upload has an operation ID. Local
        // reviewers continue to track history by timestamp.
        if store.paired {
            entry["operationId"] = row.get::<_, String>(4)?.into();
        }
        Ok(entry)
    })
    .optional()
}

pub(crate) fn answer(backend: &Backend, input: &str) -> std::result::Result<String, String> {
    // Decode using the very same CardAnswer descriptor as stock Anki,
    // including custom scheduling states. Only the ticket is Orbit data.
    let mut fields: Value = serde_json::from_str(input).map_err(|e| e.to_string())?;
    let ticket = fields["commandId"].take();
    let ticket = ticket.as_str().ok_or("Missing grade ticket.")?;
    fields
        .as_object_mut()
        .ok_or("Missing answer.")?
        .remove("commandId");
    let answer: CardAnswer = super::command_input("AnswerCard", fields)?;
    let cid = answer.card_id;
    let rating = answer
        .rating
        .checked_add(1)
        .filter(|r| (1..=4).contains(r))
        .ok_or("Invalid rating.")?;
    let stamp = answer.answered_at_millis;

    // The two callbacks run under one collection lock. Remember where
    // the queue ended before the operation. A stale outbox tail must
    // never masquerade as the receipt if capture failed to add a grade.
    let previous = Cell::new(None);
    let receipt = backend.orbit_command(
        Command::Grade(answer),
        |db| {
            if let Some(saved) = lookup(db, ticket)? {
                if saved["cardId"] != cid || saved["rating"] != rating {
                    return Err(InvalidQuery);
                }
                return Ok(Some(saved));
            }
            if db.table_exists(Some("temp"), "orbit_local")? {
                previous.set(Some(db.query_row(
                    "SELECT coalesce(max(seq),0) FROM orbit_outbox",
                    [],
                    |r| r.get::<_, i64>(0),
                )?));
            }
            Ok(None)
        },
        |db, step| {
            // Both paths require the exact history row written by the
            // scheduler. A paired grade must also have sealed exactly
            // one fresh upload. Never fall back if that insert failed.
            let store = Store::open(db, Kind::Grade)?;
            store.prepare_insert(db)?;
            let inserted = match (store.paired, previous.get()) {
                (true, Some(seq)) => db.execute(
                    "INSERT INTO main.orbit_grade_commands
                     SELECT ?1,r.id,r.cid,r.ease,?5,o.id FROM revlog r, orbit_outbox o
                     WHERE r.id=?2 AND r.cid=?3 AND r.ease=?4 AND o.seq>?6",
                    params![ticket, stamp, cid, rating, step, seq],
                )?,
                (false, None) => db.execute(
                    "INSERT INTO temp.orbit_session_grades
                     SELECT ?1,id,cid,ease,?5,NULL FROM revlog
                     WHERE id=?2 AND cid=?3 AND ease=?4",
                    params![ticket, stamp, cid, rating, step],
                )?,
                _ => return Err(InvalidQuery),
            };
            if inserted != 1 {
                return Err(InvalidQuery);
            }
            #[cfg(feature = "commit-probe")]
            if store.paired {
                commit_probe::arm(db)?;
            }
            lookup(db, ticket)?.ok_or(InvalidQuery)
        },
    )?;
    Ok(receipt.to_string())
}
