//! Two copies of a log can have the same number of changes and
//! still disagree about the past. This matters after a backup restore,
//! or if a proxy accidentally sends traffic to two independent servers.
//!
//! ```text
//!    zeroes  --hash A-->  h1  --hash B-->  h2  --hash C-->  h3
//!                          |
//!                          +----hash X-->  k2  --hash C-->  k3
//! ```
//!
//! A, B, C and X are IDs of encrypted packets. Each arrow hashes the
//! fingerprint on its left together with the next ID. A hash always
//! gives the same result for the same input. Different histories are
//! extraordinarily unlikely to produce the same 32-byte result.
//!
//! Asking for changes after row 3 with h3 must fail on the branch ending
//! in k3. Check before accepting uploads, since they may depend on B.
//! The check runs under the same SQLite write lock as the append.
//!
//! Store one digest per cursor so a phone returning after a year can
//! check its own position with one indexed lookup. The digest covers ID
//! order. A relay cannot verify the meaning of encrypted edits this way.

use super::storage_error;
use crate::{fragments, protocol::Checkpoints};
use http::StatusCode;
use rusqlite::{params, Connection, Error::InvalidQuery, Result};
use sha2::{Digest, Sha256};

pub(super) fn install(db: &Connection, collection: bool) -> Result<()> {
    let tx = db.unchecked_transaction()?;
    tx.execute_batch(
        "CREATE TABLE IF NOT EXISTS checkpoints(
            cursor INTEGER PRIMARY KEY, digest BLOB NOT NULL CHECK(length(digest)=32)
         ) STRICT;
         INSERT OR IGNORE INTO checkpoints VALUES(0,zeroblob(32));",
    )?;
    // Existing servers already have the IDs. Only the final piece of a
    // split operation needs its extra logical ID from the envelope. Read
    // just the header prefix, never materialize a collection in memory.
    {
        let mut stmt = tx.prepare(
            "SELECT cursor,id,substr(body,1,?1),verdict FROM changes
             LEFT JOIN decisions USING(cursor)
             WHERE cursor>(SELECT max(cursor) FROM checkpoints) ORDER BY cursor",
        )?;
        // Unlike a collection import, each media piece has just one
        // receipt. Never interpret encrypted media bytes as a header.
        let mut rows = stmt.query([if collection { fragments::ID } else { 0 }])?;
        while let Some(row) = rows.next()? {
            let prefix: String = row.get(2)?;
            let verdict: Option<String> = row.get(3)?;
            append(
                &tx,
                row.get(0)?,
                &row.get::<_, String>(1)?,
                &prefix,
                verdict.as_deref(),
            )?;
        }
    }
    tx.commit()
}

pub(super) fn at(db: &Connection, cursor: i64) -> Result<Vec<u8>> {
    db.prepare_cached("SELECT digest FROM checkpoints WHERE cursor=?1")?
        .query_row([cursor], |row| row.get(0))
}

// Match the native receipt journal exactly. Each step hashes the previous
// 32 raw bytes followed by one 24-character lowercase ID, or two sorted
// IDs for a completed import. Staging a piece records only its wire ID.
// A retry already present in changes never reaches this function.
pub(super) fn append(
    db: &Connection,
    cursor: i64,
    wire: &str,
    prefix: &str,
    verdict: Option<&str>,
) -> Result<()> {
    let next = advance(&at(db, cursor - 1)?, wire, prefix, verdict)?;
    db.prepare_cached("INSERT INTO checkpoints VALUES(?1,?2)")?
        .execute(params![cursor, &next[..]])?;
    Ok(())
}

pub(super) fn advance(
    previous: &[u8],
    wire: &str,
    prefix: &str,
    verdict: Option<&str>,
) -> Result<[u8; 32]> {
    let mut hash = Sha256::new();
    hash.update(previous);
    if verdict != Some("staged") && prefix.starts_with(fragments::MAGIC) {
        let logical = prefix
            .get(fragments::MAGIC.len()..fragments::ID)
            .ok_or(InvalidQuery)?;
        hash.update(wire.min(logical));
        hash.update(wire.max(logical));
    } else {
        hash.update(wire);
    }
    Ok(hash.finalize().into())
}

pub(super) fn verify(
    db: &Connection,
    cursor: i64,
    head: i64,
    expected: Option<&str>,
) -> Result<(), StatusCode> {
    if let Some(expected) = expected {
        if cursor > head || hex::encode(at(db, cursor).map_err(storage_error)?) != expected {
            return Err(StatusCode::PRECONDITION_FAILED);
        }
    } else if cursor > head {
        // Older clients on either stream only know the numeric position.
        return Err(StatusCode::CONFLICT);
    }
    Ok(())
}

// A page may stop well before the tip of the log. The next read starts
// at end. A concurrent upload can start at head to avoid a second download.
pub(super) fn positions(db: &Connection, end: i64, head: i64) -> Result<Checkpoints> {
    let digest = hex::encode(at(db, end)?);
    let tip = if head == end {
        digest.clone()
    } else {
        hex::encode(at(db, head)?)
    };
    Ok(Checkpoints {
        end: digest,
        head: tip,
    })
}
