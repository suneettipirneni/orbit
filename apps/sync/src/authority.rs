//! A version is the ID of the most recent accepted operation touching
//! an opaque resource. Compare the entire write set before advancing any
//! head. The decision and its encrypted alternative share one log entry.
mod containers;

use crate::log::storage_error;
use axum::http::StatusCode;
use rusqlite::{params, Connection, OptionalExtension};

const MAGIC: &str = "4f726269742f7772697465732f763100";
const ASSIGN: &str = "4f726269742f7772697465732f763101";
// Version two addresses individual note memberships. Only additive
// transactions can advance multiple stale heads together.
const DELTA: &str = "4f726269742f7772697465732f763200";
const ADD: &str = "4f726269742f7772697465732f763201";
const START: usize = MAGIC.len() + 8;
const WIDTH: usize = 32 + 24;
const SEED: &str = "000000000000000000000000";

pub fn install(db: &Connection) -> rusqlite::Result<()> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS versions(
        resource TEXT PRIMARY KEY, op TEXT NOT NULL
    ) STRICT;",
    )
}

// Lowercase hex and packet length were validated by the HTTP boundary.
// Reject unversioned writes. Pre-upgrade log entries remain readable.
pub fn header_size(body: &str, total: usize) -> Result<usize, StatusCode> {
    let delta = body.starts_with(DELTA) || body.starts_with(ADD);
    if (!body.starts_with(MAGIC)
        && !body.starts_with(ASSIGN)
        && !delta
        && !body.starts_with(containers::MARKER))
        || body.len() < START
    {
        return Err(StatusCode::BAD_REQUEST);
    }
    let count = usize::from_str_radix(&body[MAGIC.len()..START], 16)
        .map_err(|_| StatusCode::BAD_REQUEST)?;
    let start = containers::end(body)?;
    if total < start + 32
        || count > (total - start - 32) / WIDTH
        || (body.starts_with(ASSIGN) && count != 1)
        || (delta && count == 0)
    {
        return Err(StatusCode::BAD_REQUEST);
    }
    Ok(start + count * WIDTH)
}

pub fn decide(db: &Connection, id: &str, header: &str) -> Result<&'static str, StatusCode> {
    if id == SEED {
        return Err(StatusCode::BAD_REQUEST);
    }
    let start = containers::end(header)?;
    let guards = containers::check(db, id, &header[..start])?;
    let mut read = db
        .prepare_cached("SELECT op FROM versions WHERE resource=?1")
        .map_err(storage_error)?;
    let mut previous = "";
    let mut stale = false;
    for offset in (start..header.len()).step_by(WIDTH) {
        let resource = &header[offset..offset + 32];
        let parent = &header[offset + 32..offset + WIDTH];
        if resource <= previous || parent == id {
            return Err(StatusCode::BAD_REQUEST);
        }
        previous = resource;
        let current: Option<String> = read
            .query_row([resource], |r| r.get(0))
            .optional()
            .map_err(storage_error)?;
        if current.as_deref().unwrap_or(SEED) != parent {
            stale = true;
        }
    }
    // A stale parent is a durable conflict, not a failed HTTP request.
    // Keep its bytes for comparison. Dependent offline edits cannot build
    // on this rejected ID, even if they arrived in the same batch.
    // Scalar assignments and additions are replayed in server order. A conditional
    // transaction instead retains its stale alternative for comparison.
    let Some(advances) = guards else {
        return Ok("conflict");
    };
    if stale && !header.starts_with(ASSIGN) && !header.starts_with(ADD) {
        return Ok("conflict");
    }
    let mut put = db
        .prepare_cached("INSERT OR REPLACE INTO versions VALUES(?1,?2)")
        .map_err(storage_error)?;
    for advance in advances {
        advance.commit(&mut put)?;
    }
    for offset in (start..header.len()).step_by(WIDTH) {
        put.execute(params![&header[offset..offset + 32], id])
            .map_err(storage_error)?;
    }
    Ok(if stale { "rebased" } else { "accepted" })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_additive_or_conditional_headers_can_have_multiple_claims() {
        for (marker, count, valid) in [
            (ASSIGN, 2, false),
            (ADD, 0, false),
            (DELTA, 0, false),
            (ADD, 2, true),
            (DELTA, 2, true),
        ] {
            let prefix = format!("{marker}{count:08x}");
            let size = START + count * WIDTH;
            assert_eq!(header_size(&prefix, size + 32).is_ok(), valid);
        }
    }

    #[test]
    fn a_conditional_batch_cannot_partially_advance_a_fresh_head() {
        let db = Connection::open_in_memory().unwrap();
        install(&db).unwrap();
        let first = "1".repeat(24);
        let second = "2".repeat(24);
        let fresh = format!("{:032x}{SEED}", 1);
        let stale = format!("{:032x}{SEED}", 2);
        let one = format!("{ADD}00000001{stale}");
        assert_eq!(decide(&db, &first, &one).unwrap(), "accepted");
        let both = format!("00000002{fresh}{stale}");
        assert_eq!(
            decide(&db, &second, &format!("{DELTA}{both}")).unwrap(),
            "conflict"
        );
        let count = || {
            db.query_row(
                "SELECT count(*) FROM versions WHERE op=?1",
                [&second],
                |r| r.get::<_, i64>(0),
            )
            .unwrap()
        };
        assert_eq!(count(), 0);
        assert_eq!(
            decide(&db, &second, &format!("{ADD}{both}")).unwrap(),
            "rebased"
        );
        assert_eq!(count(), 2);
    }
}
