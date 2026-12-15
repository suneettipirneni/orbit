//! Oversize operations travel over the existing log one piece at a time.
//! Cursor movement acknowledges durable bytes. Only the last piece can
//! publish a collection edit or retire its single logical outbox entry.
//!
//! There are two retry keys. A wire ID deduplicates delivery of one piece.
//! The logical operation ID ties every piece to the original outbox row.
//!
//! ```text
//! outbox X -> [part 0] [part 1] [part 2]
//!                |        |        +-> assemble, verify and publish X
//!                +--------+----------> stage bytes and advance cursor
//! ```
//!
//! After a restart the next cursor can land in the middle of X. Keep the
//! earlier pieces durable until the transaction publishing X commits.

use super::packet::Packet;
use ring::hmac;
use rusqlite::{params, Connection, Error::InvalidQuery, OptionalExtension, Result};

// V1 sizes count hex characters. Preserve the layout across upgrades so
// retries after a lost response produce exactly the same relay packet.
pub(super) const SIZE: usize = 240 * 1024;
pub(super) const MAGIC: &str = "4f726269742f70617274732f76310001";
const ID: usize = MAGIC.len() + 24;
const INDEX: usize = ID + 8;
const HEADER: usize = INDEX + 8;
const TAG: usize = 64;

fn key(db: &Connection) -> Result<hmac::Key> {
    let secret: Vec<u8> = db.query_row("SELECT secret FROM orbit_local", [], |r| r.get(0))?;
    let derived = hmac::sign(
        &hmac::Key::new(hmac::HMAC_SHA256, &secret),
        b"Orbit/parts/v1",
    );
    Ok(hmac::Key::new(hmac::HMAC_SHA256, derived.as_ref()))
}

fn progress(db: &Connection, id: &str, total: usize) -> Result<usize> {
    let Some((next, size)): Option<(usize, usize)> = db
        .query_row(
            "SELECT part+1,total FROM orbit_fragments WHERE id=?1 ORDER BY part DESC LIMIT 1",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?
    else {
        return Ok(0);
    };
    if size != total || next >= total.div_ceil(SIZE) {
        return Err(InvalidQuery);
    }
    Ok(next)
}

// Read one range directly from SQLite. The encrypted operation remains
// byte-identical on disk even if it predates support for fragmentation.
pub(super) fn next(db: &Connection, source: &str, seq: i64, id: String) -> Result<Packet> {
    let blob = db.blob_open(source, "orbit_outbox", "body", seq, true)?;
    let total = blob.len();
    let part = progress(db, &id, total)?;
    let offset = part * SIZE;
    let mut bytes = vec![0; SIZE.min(total - offset)];
    blob.read_at_exact(&mut bytes, offset)?;
    let slice = std::str::from_utf8(&bytes).map_err(|_| InvalidQuery)?;
    let mut body = format!("{MAGIC}{id}{part:08x}{total:08x}{slice}");
    // Authenticate each range before allowing a receiver to advance its
    // cursor. The original AES-GCM tag still covers the entire operation.
    let tag = hex::encode(hmac::sign(&key(db)?, body.as_bytes()));
    body.push_str(&tag);
    Ok(Packet {
        id: tag[..24].to_owned(),
        body,
    })
}

pub(super) fn receive(db: &Connection, packet: Packet) -> Result<Option<Packet>> {
    let body = &packet.body;
    if !body.starts_with(MAGIC) {
        return Ok(Some(packet));
    }
    if !body.is_ascii() || body.len() <= HEADER + TAG || body.len() > HEADER + SIZE + TAG {
        return Err(InvalidQuery);
    }
    let (message, tag) = body.split_at(body.len() - TAG);
    let signature = hex::decode(tag).map_err(|_| InvalidQuery)?;
    hmac::verify(&key(db)?, message.as_bytes(), &signature).map_err(|_| InvalidQuery)?;
    if packet.id != tag[..24] {
        return Err(InvalidQuery);
    }
    let id = &message[MAGIC.len()..ID];
    let part = usize::from_str_radix(&message[ID..INDEX], 16).map_err(|_| InvalidQuery)?;
    let total = usize::from_str_radix(&message[INDEX..HEADER], 16).map_err(|_| InvalidQuery)?;
    let slice = &message[HEADER..];
    // A pre-upgrade peer might have already sent the full operation
    // before losing the response. Ignore its redundant authenticated parts.
    if db.query_row(
        "SELECT EXISTS(SELECT 1 FROM orbit_received WHERE id=?1)",
        [id],
        |r| r.get::<_, bool>(0),
    )? {
        return Ok(None);
    }
    if total <= SIZE
        || part != progress(db, id, total)?
        || slice.len() != SIZE.min(total - part * SIZE)
    {
        return Err(InvalidQuery);
    }
    if (part + 1) * SIZE < total {
        db.execute(
            "INSERT INTO orbit_fragments VALUES(?1,?2,?3,?4)",
            params![id, part, total, slice],
        )?;
        return Ok(None);
    }
    let mut assembled = String::with_capacity(total);
    let mut stmt =
        db.prepare_cached("SELECT body FROM orbit_fragments WHERE id=?1 ORDER BY part")?;
    let mut rows = stmt.query([id])?;
    while let Some(row) = rows.next()? {
        assembled.push_str(row.get_ref(0)?.as_str().map_err(|_| InvalidQuery)?);
    }
    assembled.push_str(slice);
    if assembled.len() != total {
        return Err(InvalidQuery);
    }
    Ok(Some(Packet {
        id: id.to_owned(),
        body: assembled,
    }))
}
