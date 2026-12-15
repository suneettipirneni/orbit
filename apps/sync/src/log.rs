//! Durable log and long-poll notifications for one collection.
//! Serialize SQLite access on a blocking thread. Keep the lock through the
//! head notification so observers never see a newer head followed by an older one.
//!
//! An exchange combines an append attempt with a pull from the caller's
//! previous checkpoint. They have different failure boundaries.
//!
//! ```text
//! BEGIN IMMEDIATE
//!   check minimum and cursor -> deduplicate -> decide -> append
//!   update protocol floor if needed
//! COMMIT
//!   notify waiters -> build bounded page -> send HTTP response
//! ```
//!
//! A failure before commit rolls back the whole batch, including decisions
//! made for earlier packets. A failure after commit can lose the reply.
//! Retry the same IDs and bytes. A duplicate reuses its first decision
//! even when intervening edits have changed the resource heads.

mod capacity;
mod usage;
pub(crate) use capacity::storage_error;
pub use usage::Usage;
mod checkpoint;
mod compatibility;
pub use compatibility::{Head, CURRENT};
mod page;
use crate::{
    authority, fragments,
    protocol::{Exchange, Page, Window},
};
use axum::http::StatusCode;
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use std::collections::HashSet;
use std::sync::{Arc, Mutex};
use tokio::sync::watch;

#[derive(Clone)]
pub struct Log {
    db: Arc<Mutex<Connection>>,
    head: watch::Sender<Head>,
    collection: bool,
}

fn head(db: &Connection) -> rusqlite::Result<i64> {
    db.query_row("SELECT coalesce(max(cursor),0) FROM changes", [], |row| {
        row.get(0)
    })
}

impl Log {
    // Set the page limit on the connection that owns every append.
    // Initialization and migrations must finish before we measure size.
    pub fn configure_capacity(&self) -> Result<(), Box<dyn std::error::Error>> {
        let db = self
            .db
            .lock()
            .map_err(|_| "Cannot configure sync storage.")?;
        capacity::configure(&db, self.collection)
    }

    pub fn new(db: Connection) -> rusqlite::Result<Self> {
        Self::open(db, true)
    }

    pub fn media(db: Connection) -> rusqlite::Result<Self> {
        Self::open(db, false)
    }

    fn open(db: Connection, collection: bool) -> rusqlite::Result<Self> {
        db.execute_batch(
            "PRAGMA journal_mode=WAL;
            PRAGMA synchronous=FULL;
            PRAGMA trusted_schema=OFF;
            CREATE TABLE IF NOT EXISTS changes(
              cursor INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, body TEXT NOT NULL
            ) STRICT;
            CREATE TABLE IF NOT EXISTS decisions(
                cursor INTEGER PRIMARY KEY, verdict TEXT NOT NULL
            ) STRICT;",
        )?;
        if collection {
            compatibility::install(&db)?;
            fragments::install(&db)?;
            authority::install(&db)?;
        } else {
            crate::media::install(&db)?;
        }
        checkpoint::install(&db, collection)?;
        let (head, _) = watch::channel(Head {
            cursor: head(&db)?,
            minimum: collection
                .then(|| compatibility::minimum(&db))
                .transpose()?,
        });
        Ok(Self {
            db: Arc::new(Mutex::new(db)),
            head,
            collection,
        })
    }

    pub fn subscribe(&self) -> watch::Receiver<Head> {
        self.head.subscribe()
    }

    // A retry after a lost response must be byte-for-byte identical. Any
    // collision rolls back the entire batch before assigning visible cursors.
    pub fn exchange(
        &self,
        request: Exchange,
        window: Window,
        hints: crate::media::Hints,
    ) -> Result<Page, StatusCode> {
        let mut db = self
            .db
            .lock()
            .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?;
        let tx = db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(storage_error)?;
        let old = head(&tx).map_err(storage_error)?;
        // A writer may have raised the minimum since HTTP admission.
        // Check inside the same transaction that assigns server order.
        let current = Head {
            cursor: old,
            minimum: self
                .collection
                .then(|| compatibility::minimum(&tx))
                .transpose()
                .map_err(storage_error)?,
        };
        if !current.accepts(request.protocol) {
            return Err(StatusCode::UPGRADE_REQUIRED);
        }
        checkpoint::verify(&tx, request.cursor, old, request.checkpoint.as_deref())?;
        // A phone may have saved through 40 and received confirmation
        // that its upload was stored at 90. If a restore lost rows 81-90,
        // checking 40 alone would let a dependent edit arrive before its
        // parent. Check both promises before writing any part of the batch.
        if let Some(receipt) = &request.receipt {
            checkpoint::verify(&tx, receipt.cursor, old, Some(&receipt.checkpoint))?;
        }
        let compact = matches!(window, Window::Delta);
        // A reference is valid only for bytes submitted in this request
        // and checked against the durable log. Earlier or interleaved
        // operations still need their full bodies, even from this device.
        let mut submitted = HashSet::new();
        for (i, packet) in request.packets.iter().enumerate() {
            if compact {
                submitted.insert(packet.id.as_str());
            }
            // Compare retries in SQLite without copying the ciphertext
            // back into the request handler.
            let prior: Option<bool> = tx
                .prepare_cached("SELECT body=?2 FROM changes WHERE id=?1")
                .map_err(storage_error)?
                .query_row(params![packet.id, packet.body], |r| r.get(0))
                .optional()
                .map_err(storage_error)?;
            match prior {
                Some(false) => return Err(StatusCode::CONFLICT),
                Some(true) => continue,
                None => {}
            }
            let verdict = if self.collection {
                match fragments::record(&tx, packet)? {
                    fragments::Record::AlreadyStored => continue,
                    fragments::Record::Complete { id, header } => {
                        Some(authority::decide(&tx, id, &header)?)
                    }
                    fragments::Record::Partial => Some("staged"),
                    fragments::Record::Whole => {
                        let length = authority::header_size(&packet.body, packet.body.len())?;
                        Some(authority::decide(&tx, &packet.id, &packet.body[..length])?)
                    }
                }
            } else {
                None
            };
            tx.execute(
                "INSERT INTO changes(id,body) VALUES(?1,?2)",
                params![packet.id, packet.body],
            )
            .map_err(storage_error)?;
            // Capture the position before inserting the digest. SQLite's
            // last_insert_rowid belongs to the most recent INSERT, which
            // could otherwise be a row in a completely different table.
            let cursor = tx.last_insert_rowid();
            let prefix = if self.collection {
                packet.body.as_str()
            } else {
                ""
            };
            checkpoint::append(&tx, cursor, &packet.id, prefix, verdict).map_err(storage_error)?;
            if let Some(value) = verdict {
                tx.execute(
                    "INSERT INTO decisions VALUES(?1,?2)",
                    params![cursor, value],
                )
                .map_err(storage_error)?;
            } else {
                hints.record(&tx, i, cursor).map_err(storage_error)?;
            }
        }
        let through = head(&tx).map_err(storage_error)?;
        if through > old && request.protocol > current.minimum {
            if let Some(version) = request.protocol {
                compatibility::advance(&tx, version).map_err(storage_error)?;
            }
        }
        tx.commit().map_err(storage_error)?;
        if through > old {
            self.head.send_replace(Head {
                cursor: through,
                minimum: request.protocol,
            });
        }
        let changes = page::read(
            &db,
            request.cursor,
            through,
            window,
            self.collection,
            page::Echoes {
                previous_head: old,
                submitted,
            },
        )?;
        let preview = match changes.last() {
            Some(last) if last.cursor < through => hints.preview(&db, last.cursor)?,
            _ => Vec::new(),
        };
        let end = changes.last().map_or(request.cursor, |entry| entry.cursor);
        let checkpoints = request
            .checkpoint
            .map(|_| checkpoint::positions(&db, end, through))
            .transpose()
            .map_err(storage_error)?;
        Ok(Page {
            checkpoints,
            encoding: None,
            preview,
            delta: compact.then_some(1),
            head: through,
            changes,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::protocol::Packet;
    fn send(r: &Log, items: &[(u64, u64)]) -> Result<Page, StatusCode> {
        r.exchange(
            Exchange {
                checkpoint: None,
                receipt: None,
                encoding: None,
                protocol: Some(2),
                cursor: 0,
                wait: false,
                packets: items
                    .iter()
                    .map(|(id, body)| Packet {
                        id: format!("{id:024x}"),
                        body: format!("4f726269742f7772697465732f76310000000000{body:032x}"),
                    })
                    .collect(),
            },
            Window::Standard,
            Default::default(),
        )
    }

    #[test]
    fn failed_batch_is_atomic_and_retry_has_no_cursor_gaps() {
        let r = Log::new(Connection::open_in_memory().unwrap()).unwrap();
        assert_eq!(send(&r, &[(1, 1), (1, 1)]).unwrap().head, 1);
        assert_eq!(
            send(&r, &[(2, 2), (1, 3)]).err(),
            Some(StatusCode::CONFLICT)
        );
        assert_eq!(send(&r, &[]).unwrap().head, 1);
        assert_eq!(send(&r, &[(3, 3)]).unwrap().changes[1].cursor, 2);
    }
}
