//! Validate transfer shape and ordering before assigning a log position.
//! A session can restart at any point. The transfer and the packet that
//! advanced it always commit in the same SQLite transaction.
//!
//! A large import has one logical ID and one wire ID per fragment. Other
//! operations can arrive between parts, including edits to the same rows.
//!
//! ```text
//! cursor 17   part 0   staged     reserve ID and save header prefix
//! cursor 18   peer     accepted   advance the peer's resources
//! cursor 19   part 1   final      compare against heads including 18
//! ```
//!
//! The server needs only the version header, which itself can span parts.
//! The final part supplies the decision for the entire operation. Advancing
//! a resource earlier could block a valid edit behind an abandoned upload.

#[cfg(not(target_arch = "wasm32"))]
use crate::{authority, log::storage_error, protocol::Packet};
use http::StatusCode;
#[cfg(not(target_arch = "wasm32"))]
use rusqlite::{params, Connection, OptionalExtension};

pub(crate) const MAGIC: &str = "4f726269742f70617274732f76310001";
pub const SIZE: usize = 240 * 1024;
pub(crate) const ID: usize = MAGIC.len() + 24;
const INDEX: usize = ID + 8;
const HEADER: usize = INDEX + 8;
const TAG: usize = 64;

#[cfg(not(target_arch = "wasm32"))]
pub fn install(db: &Connection) -> rusqlite::Result<()> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS transfers(
        id TEXT PRIMARY KEY, total INTEGER NOT NULL, next_part INTEGER NOT NULL,
        header_size INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS staged_headers(
        id TEXT, part INTEGER, data TEXT NOT NULL, PRIMARY KEY(id,part)
    ) STRICT;",
    )
}

pub enum Record<'a> {
    Whole,
    Partial,
    Complete { id: &'a str, header: String },
    AlreadyStored,
}

fn number(hex: &str) -> Result<usize, StatusCode> {
    usize::from_str_radix(hex, 16).map_err(|_| StatusCode::BAD_REQUEST)
}

pub struct Fragment<'a> {
    pub id: &'a str,
    pub part: usize,
    pub total: usize,
    pub range: &'a str,
}

pub fn parse<'a>(wire: &str, body: &'a str) -> Result<Option<Fragment<'a>>, StatusCode> {
    if !body.starts_with(MAGIC) {
        return Ok(None);
    }
    // The HTTP decoder has already enforced lowercase, even-length hex.
    if body.len() <= HEADER + TAG || body.len() > HEADER + SIZE + TAG {
        return Err(StatusCode::BAD_REQUEST);
    }
    let id = &body[MAGIC.len()..ID];
    let part = number(&body[ID..INDEX])?;
    let total = number(&body[INDEX..HEADER])?;
    let tag = &body[body.len() - TAG..];
    if total <= SIZE
        || total > 1_000_000_000
        || total % 2 != 0
        || part >= total.div_ceil(SIZE)
        || id == wire
        || &tag[..24] != wire
        || body.len() - HEADER - TAG != SIZE.min(total - part * SIZE)
    {
        return Err(StatusCode::BAD_REQUEST);
    }
    let range = &body[HEADER..body.len() - TAG];
    Ok(Some(Fragment {
        id,
        part,
        total,
        range,
    }))
}

#[cfg(not(target_arch = "wasm32"))]
pub fn record<'a>(
    db: &Connection,
    packet: &'a Packet,
    protocol: u8,
    rules: crate::policy::Rules,
) -> Result<Record<'a>, StatusCode> {
    // A logical operation ID is reserved as soon as its first part arrives.
    if db
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM transfers WHERE id=?1)",
            [&packet.id],
            |r| r.get::<_, bool>(0),
        )
        .map_err(storage_error)?
    {
        return Err(StatusCode::CONFLICT);
    }
    let Some(Fragment {
        id,
        part,
        total,
        range,
    }) = parse(&packet.id, &packet.body)?
    else {
        return Ok(Record::Whole);
    };
    let length = if part == 0 {
        // An old sender may already have uploaded this exact operation
        // whole. Return the original log entry when its retry catches up.
        if db
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM changes WHERE id=?1)",
                [id],
                |r| r.get::<_, bool>(0),
            )
            .map_err(storage_error)?
        {
            return Ok(Record::AlreadyStored);
        }
        let length = authority::upload_header(rules, range, total, protocol)?;
        if db
            .execute(
                "INSERT OR IGNORE INTO transfers VALUES(?1,?2,1,?3)",
                params![id, total, length],
            )
            .map_err(storage_error)?
            != 1
        {
            return Err(StatusCode::CONFLICT);
        }
        length
    } else {
        db.query_row(
            "UPDATE transfers SET next_part=next_part+1
         WHERE id=?1 AND total=?2 AND next_part=?3 RETURNING header_size",
            params![id, total, part],
            |r| r.get::<_, usize>(0),
        )
        .optional()
        .map_err(storage_error)?
        .ok_or(StatusCode::CONFLICT)?
    };
    // Headers can themselves span several packets for a large import.
    // Keep only the version claims. No resource is reserved until commit.
    let take = length.saturating_sub(part * SIZE).min(range.len());
    if take > 0 {
        db.execute(
            "INSERT INTO staged_headers VALUES(?1,?2,?3)",
            params![id, part, &range[..take]],
        )
        .map_err(storage_error)?;
    }
    if (part + 1) * SIZE < total {
        return Ok(Record::Partial);
    }
    let header: String = db
        .query_row(
            "SELECT group_concat(data,'' ORDER BY part) FROM staged_headers WHERE id=?1",
            [id],
            |r| r.get(0),
        )
        .map_err(storage_error)?;
    if header.len() != length {
        return Err(StatusCode::CONFLICT);
    }
    db.execute("DELETE FROM staged_headers WHERE id=?1", [id])
        .map_err(storage_error)?;
    Ok(Record::Complete { id, header })
}
