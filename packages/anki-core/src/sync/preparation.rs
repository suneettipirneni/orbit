//! Only the collection owner touches SQLite. Authentication and decoding
//! run on an isolated worker whose result belongs to one log position.
//!
//! A worker may spend longer decoding an import than the user takes to
//! answer another card. Do not hold the collection transaction while it
//! runs. The job's cursor and ID identify the only continuation allowed to
//! consume its result. The owner must still compare against live rows when
//! publishing because local edits may have committed during decoding.

use super::{
    apply::{invalid_packet, publish, Decoded},
    bulk,
    packet::Packet,
    versions::Verdict,
};
use rusqlite::{Connection, Error::InvalidQuery, Result};
use serde_json::{json, Value};
use std::{
    sync::{Arc, Mutex},
    thread::{Builder, JoinHandle},
};

#[derive(Clone, Default)]
pub(crate) struct Preparation(Arc<Mutex<Option<Job>>>);

struct Job {
    cursor: i64,
    wire: String,
    phase: Phase,
}

enum Phase {
    Decoding(JoinHandle<Result<Decoded>>),
    Staging(Decoded, bulk::Stage),
}

fn pending(waiting: bool) -> (Value, bool) {
    (
        json!({"changed":[], "preparing":true, "waiting":waiting}),
        false,
    )
}

impl Preparation {
    pub(super) fn cancel(&self, db: &Connection) -> Result<()> {
        if self.0.lock().map_err(|_| InvalidQuery)?.take().is_some() {
            bulk::clear(db)?;
        }
        Ok(())
    }

    pub(super) fn start(
        &self,
        cursor: i64,
        wire: String,
        secret: Vec<u8>,
        packet: Packet,
        verdict: Option<Verdict>,
    ) -> Result<(Value, bool)> {
        let task = Builder::new()
            .name("orbit-decode".into())
            .spawn(move || Decoded::new(&secret, packet, verdict))
            .map_err(|_| InvalidQuery)?;
        *self.0.lock().map_err(|_| InvalidQuery)? = Some(Job {
            cursor,
            wire,
            phase: Phase::Decoding(task),
        });
        Ok(pending(true))
    }

    pub(super) fn resume(&self, db: &Connection, cursor: i64, id: &str) -> Result<(Value, bool)> {
        let mut slot = self.0.lock().map_err(|_| InvalidQuery)?;
        let job = slot.as_ref().ok_or(InvalidQuery)?;
        let last: i64 = db.query_row("SELECT cursor FROM orbit_stream", [], |r| r.get(0))?;
        if job.cursor != cursor || job.wire != id || last.checked_add(1) != Some(cursor) {
            return Err(InvalidQuery);
        }
        if matches!(&job.phase,Phase::Decoding(handle) if !handle.is_finished()) {
            return Ok(pending(true));
        }
        let mut job = slot.take().ok_or(InvalidQuery)?;
        let (mut decoded, mut stage) = match job.phase {
            Phase::Decoding(handle) => {
                // A worker crash is not evidence about the encrypted data.
                // Propagate it separately from a completed verification failure.
                let decoded = match handle.join().map_err(|_| InvalidQuery)? {
                    Err(InvalidQuery) => return Ok(invalid_packet()),
                    result => result?,
                };
                if !bulk::eligible(&decoded) {
                    return publish(db.unchecked_transaction()?, cursor, id, decoded, false);
                }
                (decoded, bulk::Stage::default())
            }
            Phase::Staging(decoded, stage) => (decoded, stage),
        };
        match stage.advance(db, &mut decoded) {
            Ok(false) => {
                job.phase = Phase::Staging(decoded, stage);
                *slot = Some(job);
                Ok(pending(false))
            }
            step => {
                let result = step
                    .and_then(|_| publish(db.unchecked_transaction()?, cursor, id, decoded, true));
                // A cleanup failure after COMMIT must not report the operation
                // as uncommitted. The next job also clears its workspace.
                let _ = bulk::clear(db);
                result
            }
        }
    }
}
