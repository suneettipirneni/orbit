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

mod append;
mod blobs;
pub use blobs::PendingPage;
mod archive;
mod capacity;
mod packing;
mod storage;
mod usage;
pub use capacity::storage_error;
pub use usage::Usage;
mod checkpoint;
mod compatibility;
pub use compatibility::{Head, CURRENT};
mod page;
use crate::{
    authority, fragments,
    protocol::{Exchange, Page, Window},
};
use http::StatusCode;
use rusqlite::Connection;
use std::sync::{Arc, Mutex};
use tokio::sync::watch;

#[derive(Clone)]
pub struct Log {
    db: Arc<Mutex<Connection>>,
    head: watch::Sender<Head>,
    layout: packing::Layout,
    preview_bytes: usize,
    rules: Option<crate::policy::Rules>,
}

fn head(db: &Connection) -> rusqlite::Result<i64> {
    db.query_row("SELECT coalesce(max(cursor),0) FROM changes", [], |row| {
        row.get(0)
    })
}

impl Log {
    // Set the page limit on the connection that owns every append.
    // Initialization and migrations must finish before we measure size.
    pub fn limit(&self, bytes: u64) -> rusqlite::Result<u64> {
        let db = self.db.lock().map_err(|_| rusqlite::Error::InvalidQuery)?;
        capacity::limit(&db, bytes)
    }

    pub fn new(db: Connection, rules: crate::policy::Rules) -> rusqlite::Result<Self> {
        crate::policy::validate(rules)?;
        Self::open(db, Some(rules))
    }

    pub fn media(db: Connection) -> rusqlite::Result<Self> {
        Self::open(db, None)
    }

    fn open(db: Connection, rules: Option<crate::policy::Rules>) -> rusqlite::Result<Self> {
        let collection = rules.is_some();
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
            layout: packing::Layout::open(&db)?,
            preview_bytes: crate::media::MAX_PREVIEW_BYTES,
            db: Arc::new(Mutex::new(db)),
            head,
            rules,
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
        self.prepare_exchange(request, window, hints)?
            .into_local()
            .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)
    }

    /// Keep authorization and the SQLite commit together. Resolve external
    /// bodies only after releasing both the access guard and the writer.
    pub fn prepare_exchange(
        &self,
        request: Exchange,
        window: Window,
        hints: crate::media::Hints,
    ) -> Result<PendingPage, StatusCode> {
        // A non-HTTP consumer must meet the same bounds and encoding
        // guarantees before the parser can safely slice a header.
        if !request.valid(window)
            || request.encoding.is_some()
            || !hints.valid_for(request.packets.len(), self.rules.is_none())
        {
            return Err(StatusCode::BAD_REQUEST);
        }
        let mut db = self
            .db
            .lock()
            .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?;
        // Keep the lock through publication and the bounded read. A
        // second writer must not move the head between these stages.
        let committed = append::commit(&mut db, self.rules, &request, &hints, self.layout)?;
        if committed.through > committed.previous {
            self.head.send_replace(Head {
                cursor: committed.through,
                minimum: request.protocol,
            });
        }
        page::response(
            &db,
            self.rules.is_some(),
            &request,
            window,
            &hints,
            self.preview_bytes,
            committed,
        )
        .map(PendingPage)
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
                        body: format!("1111111111111111111111111111111100000000{body:032x}"),
                    })
                    .collect(),
            },
            Window::Standard,
            Default::default(),
        )
    }

    #[test]
    fn waiters_only_see_new_committed_positions() {
        let log = Log::new(
            Connection::open_in_memory().unwrap(),
            crate::authority::fixtures::RULES,
        )
        .unwrap();
        let mut listener = log.subscribe();
        send(&log, &[(1, 1)]).unwrap();
        assert!(listener.has_changed().unwrap());
        assert_eq!(listener.borrow_and_update().cursor, 1);

        // A retry after a lost reply still gets the first decision. It
        // must not wake every other device waiting for new work.
        assert_eq!(send(&log, &[(1, 1)]).unwrap().head, 1);
        assert!(!listener.has_changed().unwrap());

        // The first packet would take position 2, but the second packet
        // reuses an ID with different bytes. Neither gets announced.
        assert_eq!(
            send(&log, &[(2, 2), (1, 3)]).err(),
            Some(StatusCode::CONFLICT)
        );
        assert!(!listener.has_changed().unwrap());
        send(&log, &[(2, 2), (3, 3)]).unwrap();
        assert_eq!(listener.borrow_and_update().cursor, 3);
    }

    #[test]
    fn failed_batch_is_atomic_and_retry_has_no_cursor_gaps() {
        let r = Log::new(
            Connection::open_in_memory().unwrap(),
            crate::authority::fixtures::RULES,
        )
        .unwrap();
        assert_eq!(send(&r, &[(1, 1), (1, 1)]).unwrap().head, 1);
        assert_eq!(
            send(&r, &[(2, 2), (1, 3)]).err(),
            Some(StatusCode::CONFLICT)
        );
        assert_eq!(send(&r, &[]).unwrap().head, 1);
        assert_eq!(send(&r, &[(3, 3)]).unwrap().changes[1].cursor, 2);
    }
}
