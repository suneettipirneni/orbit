//! Amortize a durable SQLite commit across a short run of ordinary
//! changes. Never combine their server decisions or mutate their order.
//!
//! A group reduces disk flushes during catch-up. Each operation still has
//! its own savepoint so a later decoding or write error can be isolated.
//!
//! ```text
//! transaction [save 41] [save 42] [rollback 43] -> commit through 42
//! next call                                     -> retry 43 first
//! ```
//!
//! A time check between entries keeps the collection owner available for
//! local grades. The time bound is cooperative. A single slow entry can
//! exceed it. A zero-length prefix hands control to the single-entry path,
//! which also knows how to resume fragmented imports.

use super::{
    apply::{write, Decoded},
    fragments,
    packet::{self, Packet},
    review_scope::ReviewScope,
    versions::Verdict,
};
use rusqlite::{Connection, Error::InvalidQuery, Result};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::BTreeSet,
    time::{Duration, Instant},
};

#[derive(Deserialize)]
pub(super) struct Entry {
    cursor: i64,
    id: String,
    body: String,
    verdict: Verdict,
}

pub(super) fn apply(db: &Connection, entries: Vec<Entry>) -> Result<(Value, bool)> {
    if entries.is_empty() || entries.len() > 16 {
        return Err(InvalidQuery);
    }
    let start = Instant::now();
    let mut tx = db.unchecked_transaction()?;
    let secret = packet::secret(&tx)?;
    let mut last: i64 = tx.query_row("SELECT cursor FROM orbit_stream", [], |r| r.get(0))?;
    let mut scope = ReviewScope::default();
    let mut keys = BTreeSet::new();
    let mut applied = 0;
    for Entry {
        cursor,
        id,
        body,
        verdict,
    } in entries
    {
        if last.checked_add(1) != Some(cursor) {
            return Err(InvalidQuery);
        }
        // A tiny final fragment can represent a very large operation. Let
        // the cooperative decoder handle it, including when it comes first.
        if body.len() > 4096 || body.starts_with(fragments::MAGIC) {
            break;
        }
        // Decode before opening the savepoint. If authentication fails,
        // commit only the earlier entries. A zero prefix asks the host
        // to use the single-entry path, which can report the exact pause.
        let decoded = match Decoded::new(
            &secret,
            Packet {
                id: id.clone(),
                body,
            },
            Some(verdict),
        ) {
            Err(InvalidQuery) => break,
            result => result?,
        };
        let mut save = tx.savepoint()?;
        // The savepoint can roll back, or just retire a local upload
        // whose answer is already visible. Neither case changes what
        // the scheduler sees. Keep the packet's evidence private until
        // we know which rows the transaction actually published.
        let mut packet_scope = ReviewScope::default();
        match write(&save, cursor, &id, decoded, false, &mut packet_scope) {
            Ok((changed, _)) => {
                save.commit()?;
                if !changed.is_empty() {
                    scope.include(packet_scope);
                    keys.extend(changed);
                }
                applied += 1;
                last = cursor;
            }
            Err(err) if applied == 0 => return Err(err),
            Err(_) => {
                // Publish the prefix. Retry the failed operation first on
                // the next call. A failed rollback must abort the group.
                save.rollback()?;
                save.commit()?;
                break;
            }
        }
        if start.elapsed() >= Duration::from_millis(2) {
            break;
        }
    }
    tx.commit()?;
    let mut result = json!({"applied":applied,"changed":keys});
    if !keys.is_empty() {
        scope.attach(&mut result);
    }
    Ok((result, !keys.is_empty()))
}
