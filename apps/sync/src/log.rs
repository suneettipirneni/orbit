//! Durable log and long-poll notifications for one collection.
//! Serialize SQLite access on a blocking thread. Keep the lock through the
//! head notification so observers never see a newer head followed by an older one.
use crate::{
    authority, fragments,
    protocol::{Entry, Exchange, Page, Window},
};
use axum::http::StatusCode;
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use std::collections::HashSet;
use std::sync::{Arc, Mutex};
use tokio::sync::watch;

const PAGE: usize = 256 * 1024;
#[derive(Clone)]
pub struct Log {
    db: Arc<Mutex<Connection>>,
    head: watch::Sender<i64>,
    collection: bool,
}

fn head(db: &Connection) -> rusqlite::Result<i64> {
    db.query_row("SELECT coalesce(max(cursor),0) FROM changes", [], |row| {
        row.get(0)
    })
}

pub(super) fn storage_error(e: rusqlite::Error) -> StatusCode {
    eprintln!("SQLite operation failed: {:?}", e.sqlite_error_code());
    StatusCode::SERVICE_UNAVAILABLE
}

impl Log {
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
            fragments::install(&db)?;
            authority::install(&db)?;
        } else {
            crate::media::install(&db)?;
        }
        let (head, _) = watch::channel(head(&db)?);
        Ok(Self {
            db: Arc::new(Mutex::new(db)),
            head,
            collection,
        })
    }

    pub fn subscribe(&self) -> watch::Receiver<i64> {
        self.head.subscribe()
    }

    pub fn compatible(&self, request: &Exchange) -> bool {
        request.protocol == self.collection.then_some(2)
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
        if request.cursor > old {
            return Err(StatusCode::CONFLICT);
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
            let prior: Option<String> = tx
                .query_row("SELECT body FROM changes WHERE id=?1", [&packet.id], |r| {
                    r.get(0)
                })
                .optional()
                .map_err(storage_error)?;
            match prior {
                Some(bytes) if bytes != packet.body => return Err(StatusCode::CONFLICT),
                Some(_) => continue,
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
            if let Some(value) = verdict {
                tx.execute(
                    "INSERT INTO decisions VALUES(?1,?2)",
                    params![tx.last_insert_rowid(), value],
                )
                .map_err(storage_error)?;
            } else {
                hints
                    .record(&tx, i, tx.last_insert_rowid())
                    .map_err(storage_error)?;
            }
        }
        let through = head(&tx).map_err(storage_error)?;
        tx.commit().map_err(storage_error)?;
        if through > old {
            self.head.send_replace(through);
        }
        let mut stmt = db
            .prepare_cached(
                "SELECT cursor,id,body,verdict FROM changes LEFT JOIN decisions USING(cursor)
                 WHERE cursor>?1 ORDER BY cursor LIMIT ?2",
            )
            .map_err(storage_error)?;
        let mut rows = stmt
            .query(params![request.cursor, window.limit()])
            .map_err(storage_error)?;
        // The bound counts the expanded ciphertext, including echoes.
        // Large fragment transfers keep their existing one-piece cadence.
        let mut budget = if compact { PAGE * 2 } else { PAGE };
        let mut bytes = 0;
        let mut changes = vec![];
        while let Some(row) = rows.next().map_err(storage_error)? {
            let body: String = row.get(2).map_err(storage_error)?;
            if body.len() > 240 * 1024 {
                budget = PAGE;
            }
            if !changes.is_empty() && bytes + body.len() > budget {
                break;
            }
            bytes += body.len();
            let id: String = row.get(1).map_err(storage_error)?;
            let echo = submitted.contains(id.as_str());
            changes.push(Entry {
                cursor: row.get(0).map_err(storage_error)?,
                id,
                echo: echo.then_some(true),
                body: (!echo).then_some(body),
                verdict: if self.collection {
                    Some(
                        row.get::<_, Option<String>>(3)
                            .map_err(storage_error)?
                            .unwrap_or_else(|| "legacy".into()),
                    )
                } else {
                    None
                },
            });
        }
        let preview = match changes.last() {
            Some(last) if last.cursor < through => hints.preview(&db, last.cursor)?,
            _ => Vec::new(),
        };
        Ok(Page {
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
