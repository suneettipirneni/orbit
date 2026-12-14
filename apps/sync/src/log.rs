//! Durable log and long-poll notifications for one collection.
//! Serialize SQLite access on a blocking thread. Keep the lock through the
//! head notification so observers never see a newer head followed by an older one.
use crate::protocol::{Entry, Exchange, Page, LIMIT};
use axum::http::StatusCode;
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use std::sync::{Arc, Mutex};
use tokio::sync::watch;

const PAGE: usize = 256 * 1024;
#[derive(Clone)]
pub struct Log {
    db: Arc<Mutex<Connection>>,
    head: watch::Sender<i64>,
}

fn head(db: &Connection) -> rusqlite::Result<i64> {
    db.query_row("SELECT coalesce(max(cursor),0) FROM changes", [], |row| {
        row.get(0)
    })
}

fn storage_error(e: rusqlite::Error) -> StatusCode {
    eprintln!("SQLite operation failed: {:?}", e.sqlite_error_code());
    StatusCode::SERVICE_UNAVAILABLE
}

impl Log {
    pub fn new(db: Connection) -> rusqlite::Result<Self> {
        db.execute_batch(
            "PRAGMA journal_mode=WAL;
            PRAGMA synchronous=FULL;
            PRAGMA trusted_schema=OFF;
            CREATE TABLE IF NOT EXISTS changes(
              cursor INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, body TEXT NOT NULL
            ) STRICT;",
        )?;
        let (head, _) = watch::channel(head(&db)?);
        Ok(Self {
            db: Arc::new(Mutex::new(db)),
            head,
        })
    }

    pub fn subscribe(&self) -> watch::Receiver<i64> {
        self.head.subscribe()
    }

    // A retry after a lost response must be byte-for-byte identical. Any
    // collision rolls back the entire batch before assigning visible cursors.
    pub fn exchange(&self, request: Exchange) -> Result<Page, StatusCode> {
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
        for packet in request.packets {
            let prior: Option<String> = tx
                .query_row("SELECT body FROM changes WHERE id=?1", [&packet.id], |r| {
                    r.get(0)
                })
                .optional()
                .map_err(storage_error)?;
            match prior {
                Some(bytes) if bytes != packet.body => return Err(StatusCode::CONFLICT),
                Some(_) => continue,
                None => tx
                    .execute(
                        "INSERT INTO changes(id,body) VALUES(?1,?2)",
                        params![packet.id, packet.body],
                    )
                    .map_err(storage_error)?,
            };
        }
        let through = head(&tx).map_err(storage_error)?;
        tx.commit().map_err(storage_error)?;
        if through > old {
            self.head.send_replace(through);
        }
        let mut stmt = db
            .prepare_cached(
                "SELECT cursor,id,body FROM changes WHERE cursor>?1 ORDER BY cursor LIMIT ?2",
            )
            .map_err(storage_error)?;
        let mut rows = stmt
            .query(params![request.cursor, LIMIT])
            .map_err(storage_error)?;
        let mut bytes = 0;
        let mut changes = vec![];
        while let Some(row) = rows.next().map_err(storage_error)? {
            let body: String = row.get(2).map_err(storage_error)?;
            if !changes.is_empty() && bytes + body.len() > PAGE {
                break;
            }
            bytes += body.len();
            changes.push(Entry {
                cursor: row.get(0).map_err(storage_error)?,
                id: row.get(1).map_err(storage_error)?,
                body,
            });
        }
        Ok(Page {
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
        r.exchange(Exchange {
            cursor: 0,
            wait: false,
            packets: items
                .iter()
                .map(|(id, body)| Packet {
                    id: format!("{id:024x}"),
                    body: format!("{body:032x}"),
                })
                .collect(),
        })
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
