//! A cursor says how many packets this device saved. A checkpoint also
//! tells us *which* packets, in order. Imagine a server restored from an
//! old backup while the phone was offline. Both copies can reach row 3.
//!
//! ```text
//! phone     A -> B -> C    cursor 3, digest of A B C
//! restored  A -> X -> C    cursor 3, digest of A X C
//! ```
//!
//! The letters stand for packet IDs. A digest is a short fingerprint
//! produced by a hash function. We start with 32 zero bytes. Each new
//! fingerprint depends on both the preceding one and the next ID.
//!
//! The row 2 difference survives even though both lists end with C.
//! Only 32 bytes have to survive between steps. The server independently
//! does the same computation in packages/sync-engine/src/log/checkpoint.rs.
//!
//! Never copy a digest from an HTTP reply into this table. Only the
//! transaction saving the corresponding changes knows how far replay
//! actually got before a crash.
//!
//! This detects disagreement about ordered IDs. It does not authenticate
//! a server or replace the checks on encrypted packet bodies and verdicts.

use ring::digest::{Context, SHA256};
use rusqlite::{params, Connection, Error::InvalidQuery, Result};

pub(crate) fn extend(previous: &[u8], ids: &str) -> Vec<u8> {
    let mut hash = Context::new(&SHA256);
    hash.update(previous);
    hash.update(ids.as_bytes());
    hash.finish().as_ref().to_vec()
}

// Collection and media each own a different SQLite database. They use
// the same fingerprint algorithm but keep independent receipts and rows.
//
//    collection.anki2           orbit-media/state.sqlite
//    orbit_stream: 42           stream: 42
//    last grade: Good           second piece of a recording
//
// Choosing the stream selects the existing tables in that database. Both
// keep a private orbit_checkpoint. No cross-database lock or shared count.
#[derive(Clone, Copy)]
pub(crate) enum Stream {
    Collection,
    Media,
}

impl Stream {
    pub(crate) fn install(self, db: &Connection) -> Result<()> {
        db.execute_batch(
            "CREATE TABLE IF NOT EXISTS orbit_checkpoint(
             singleton INTEGER PRIMARY KEY CHECK(singleton=1),
             cursor INTEGER NOT NULL, digest BLOB NOT NULL CHECK(length(digest)=32));
         INSERT OR IGNORE INTO orbit_checkpoint VALUES(1,0,zeroblob(32));",
        )?;
        let (mut position, mut digest, end): (i64, Vec<u8>, i64) = db.query_row(
            match self {
                Self::Collection => {
                    "SELECT c.cursor,c.digest,s.cursor FROM orbit_checkpoint c, orbit_stream s"
                }
                Self::Media => {
                    "SELECT c.cursor,c.digest,s.cursor FROM orbit_checkpoint c, stream s"
                }
            },
            [],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )?;
        if position == end {
            return Ok(());
        }

        // Older versions kept every receipt but no digest. Rebuild once from
        // those small IDs, without opening cards or replaying old grades. The
        // last fragment records two IDs under one cursor (piece and operation).
        // Sorting both makes their order unambiguous even in an old database
        // where we can't tell which one belonged to the piece.
        // Every media chunk has exactly one receipt, including a deletion.
        let mut stmt = db.prepare(match self {
            Self::Collection => {
                "SELECT cursor,group_concat(id,'' ORDER BY id) FROM orbit_received
                 WHERE cursor>?1 GROUP BY cursor ORDER BY cursor"
            }
            Self::Media => "SELECT cursor,id FROM received WHERE cursor>?1 ORDER BY cursor",
        })?;
        let mut rows = stmt.query([position])?;
        while let Some(row) = rows.next()? {
            position += 1;
            let ids: String = row.get(1)?;
            if row.get::<_, i64>(0)? != position || !matches!(ids.len(), 24 | 48) {
                return Err(InvalidQuery);
            }
            digest = extend(&digest, &ids);
        }
        if position != end {
            return Err(InvalidQuery);
        }
        db.execute(
            "UPDATE orbit_checkpoint SET cursor=?1,digest=?2",
            params![end, digest],
        )?;
        Ok(())
    }

    // The caller has already inserted the receipts. Advance once per packet,
    // including a staged fragment that has not changed anything on screen.
    pub(crate) fn advance(
        self,
        db: &Connection,
        cursor: i64,
        wire: &str,
        operation: &str,
    ) -> Result<()> {
        let previous: Vec<u8> = db
            .prepare_cached("SELECT digest FROM orbit_checkpoint WHERE cursor=?1")?
            .query_row([cursor - 1], |r| r.get(0))?;
        let digest = if wire == operation {
            extend(&previous, wire)
        } else {
            extend(
                &previous,
                &format!("{}{}", wire.min(operation), wire.max(operation)),
            )
        };
        db.prepare_cached("UPDATE orbit_checkpoint SET cursor=?1,digest=?2")?
            .execute(params![cursor, digest])?;
        db.prepare_cached(match self {
            Self::Collection => "UPDATE orbit_stream SET cursor=?1",
            Self::Media => "UPDATE stream SET cursor=?1",
        })?
        .execute([cursor])?;
        Ok(())
    }

    // Read both values together. A missing matching row is a local error.
    // Silently dropping the checkpoint would disable the check on the relay.
    pub(crate) fn current(self, db: &Connection) -> Result<(i64, String)> {
        let sql = match self {
            Self::Collection => {
                "SELECT cursor,lower(hex(digest))
                FROM orbit_stream JOIN orbit_checkpoint USING(cursor)"
            }
            Self::Media => {
                "SELECT cursor,lower(hex(digest))
                FROM stream JOIN orbit_checkpoint USING(cursor)"
            }
        };
        db.prepare_cached(sql)?
            .query_row([], |r| Ok((r.get(0)?, r.get(1)?)))
    }
}
