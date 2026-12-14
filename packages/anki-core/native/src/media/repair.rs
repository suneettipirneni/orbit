//! A receipt proves that we once saved a packet. It cannot prove that
//! an unfinished download still has all its bytes after a disk restore.
//!
//! Imagine a recording split into A, B and C with a photo in between.
//!
//! ```text
//! relay position       1       2       3       4
//!                     [A]   [photo]   [B]     [C]
//! SQLite                               ^ confirmed through 3
//! recording.part      [A]             [..]    lost the rest of B
//! repair request              ^ read after 2, also prove 3
//! ```
//!
//! We only need B. Look up the checkpoint just before that piece, ask
//! the relay for the next page and write B again. The regular cursor
//! stays at 3. A crash before the write finishes leaves the same gap,
//! so the next request tries B again. C will still go through the usual
//! full-file checksum and install, once. No history is undone.

use super::{
    capture,
    crypto::{self, Packet, CHUNK},
    receive::Outcome,
    staging,
    state::Store,
    Result,
};
use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};

// Only unfinished transfers have seek entries. The pair (transfer,
// byte offset) identifies a piece even if unrelated files arrived
// between pieces. A partly written piece must restart at its boundary.
fn first_gap(store: &Store) -> Result<Option<(i64, Vec<u8>)>> {
    let mut stmt = store
        .db
        .prepare("SELECT transfer,offset,size,hash FROM partial")?;
    let mut rows = stmt.query([])?;
    let mut earliest: Option<(i64, Vec<u8>)> = None;
    while let Some(row) = rows.next()? {
        let transfer: String = row.get(0)?;
        let path = store.private.join(format!("{transfer}.part"));
        let length = staging::length(&path)?;
        let saved: u64 = row.get(1)?;
        if length >= saved {
            continue;
        }
        // A successful final rename followed by a crash leaves no
        // staging file either. The ordinary final-packet path can reuse
        // that verified object without downloading the whole file again.
        if length == 0 && !path.try_exists()? && row.get::<_, u64>(2)? - saved <= CHUNK as u64 {
            let hash: String = row.get(3)?;
            let object = store.private.join(&hash);
            if object.try_exists()? && capture::hash(&mut std::fs::File::open(object)?)? == hash {
                continue;
            }
        }
        let offset = length - length % CHUNK as u64;
        let position = store
            .db
            .query_row(
                "SELECT cursor,digest FROM partial_seek WHERE transfer=?1 AND offset=?2",
                params![transfer, offset],
                |r| Ok((r.get::<_, i64>(0)?, r.get::<_, Vec<u8>>(1)?)),
            )
            .optional()?;
        let Some(position) = position else {
            // A download begun on an older build has receipts but no
            // byte-to-position index. Walk the old prefix once, one
            // bounded page per turn. Persist the scan across restarts.
            store.db.execute(
                "INSERT OR IGNORE INTO repair_scan VALUES(1,0,zeroblob(32))",
                [],
            )?;
            return Ok(Some(store.db.query_row(
                "SELECT cursor,digest FROM repair_scan",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )?));
        };
        if earliest.as_ref().is_none_or(|p| position.0 < p.0) {
            earliest = Some(position);
        }
    }
    // The old prefix may end with unrelated rows. Once all missing
    // chunks have a seek entry, there is no reason to scan that tail.
    if store
        .db
        .query_row("SELECT EXISTS(SELECT 1 FROM repair_scan)", [], |r| {
            r.get::<_, bool>(0)
        })?
    {
        store.db.execute("DELETE FROM repair_scan", [])?;
    }
    Ok(earliest)
}

pub fn plan(store: &Store, page: &mut Value) -> Result<bool> {
    let Some((cursor, digest)) = first_gap(store)? else {
        return Ok(false);
    };
    // Seeking backwards alone would allow uploads to a restored server
    // missing a later change we already accepted. The relay must verify
    // BOTH positions before storing any local edit. A preview receipt can
    // cover an even longer prefix, in which case keep that stronger proof.
    if page.get("receipt").is_none() {
        page["receipt"] = json!({"cursor":page["cursor"], "checkpoint":page["checkpoint"]});
    }
    page["cursor"] = cursor.into();
    page["checkpoint"] = hex::encode(digest).into();
    Ok(true)
}

// Called inside the receive transaction after matching the packet ID
// to our receipt at this exact cursor. The ID is public. We must still
// open the encrypted body before trusting a filename, offset or byte.
// Never repeat an acknowledgement, create a conflict or install a file
// here. Those effects belong exclusively to forward replay.
pub fn replay(store: &Store, cursor: i64, last: i64, packet: &Packet) -> Result<Outcome> {
    let db = &store.db;
    let previous = cursor - 1;
    let scan: Option<Vec<u8>> = db
        .query_row(
            "SELECT digest FROM repair_scan WHERE cursor=?1",
            [previous],
            |r| r.get(0),
        )
        .optional()?;
    if scan.is_none()
        && !db.query_row(
            "SELECT EXISTS(SELECT 1 FROM partial_seek WHERE cursor=?1)",
            [previous],
            |r| r.get::<_, bool>(0),
        )?
    {
        return Ok(Outcome::Applied);
    }
    let Ok((h, data)) = crypto::open(&store.key, packet) else {
        return Ok(Outcome::InvalidPacket);
    };
    let end = h.offset + data.len() as u64;
    let unfinished = db.query_row(
        "SELECT EXISTS(SELECT 1 FROM partial WHERE transfer=?1 AND name=?2
         AND base=?3 AND hash=?4 AND size=?5 AND offset>=?6)",
        params![h.transfer, h.name, h.base, h.hash, h.size, end],
        |r| r.get::<_, bool>(0),
    )?;
    if unfinished {
        let path = store.private.join(format!("{}.part", h.transfer));
        let length = staging::length(&path)?;
        if h.offset <= length && length < end {
            staging::append(&path, h.offset, &data)?;
        }
    }
    if let Some(digest) = scan {
        // Legacy scans encounter unrelated rows too. Hash every matched
        // ID in order so the next request can prove its starting point.
        if unfinished {
            db.execute(
                "INSERT OR IGNORE INTO partial_seek VALUES(?1,?2,?3,?4)",
                params![h.transfer, h.offset, previous, digest],
            )?;
        }
        if cursor == last {
            db.execute("DELETE FROM repair_scan", [])?;
        } else {
            db.execute(
                "UPDATE repair_scan SET cursor=?1,digest=?2",
                params![cursor, crate::checkpoint::extend(&digest, &packet.id)],
            )?;
        }
    }
    Ok(Outcome::Applied)
}
