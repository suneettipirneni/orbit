//! A version is the ID of the most recent accepted operation touching
//! an opaque resource. Compare the entire write set before advancing any
//! head. The decision and its encrypted alternative share one log entry.
use crate::log::storage_error;
use axum::http::StatusCode;
use rusqlite::{params, Connection, OptionalExtension};

const MAGIC: &str = "4f726269742f7772697465732f763100";
const ASSIGN: &str = "4f726269742f7772697465732f763101";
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
    if (!body.starts_with(MAGIC) && !body.starts_with(ASSIGN)) || body.len() < START {
        return Err(StatusCode::BAD_REQUEST);
    }
    let count = usize::from_str_radix(&body[MAGIC.len()..START], 16)
        .map_err(|_| StatusCode::BAD_REQUEST)?;
    if total < START + 32
        || count > (total - START - 32) / WIDTH
        || (body.starts_with(ASSIGN) && count != 1)
    {
        return Err(StatusCode::BAD_REQUEST);
    }
    Ok(START + count * WIDTH)
}

pub fn decide(db: &Connection, id: &str, header: &str) -> Result<&'static str, StatusCode> {
    if id == SEED {
        return Err(StatusCode::BAD_REQUEST);
    }
    let mut read = db
        .prepare_cached("SELECT op FROM versions WHERE resource=?1")
        .map_err(storage_error)?;
    let mut previous = "";
    let mut stale = false;
    for offset in (START..header.len()).step_by(WIDTH) {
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
    // Scalar assignments are replayed in server order. A conditional
    // transaction instead retains its stale alternative for comparison.
    if stale && !header.starts_with(ASSIGN) {
        return Ok("conflict");
    }
    let mut put = db
        .prepare_cached("INSERT OR REPLACE INTO versions VALUES(?1,?2)")
        .map_err(storage_error)?;
    for offset in (START..header.len()).step_by(WIDTH) {
        put.execute(params![&header[offset..offset + 32], id])
            .map_err(storage_error)?;
    }
    Ok(if stale { "rebased" } else { "accepted" })
}
