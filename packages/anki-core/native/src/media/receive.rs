//! Each acknowledged cursor covers durable bytes. The last chunk records a
//! separate install intent, so an interrupted publish resumes on the next RPC.
//!
//! SQLite cannot roll back bytes already written to a file. Write the
//! chunk first, then record how many bytes are safe to keep. If the app
//! stops between those steps the next attempt starts at the saved offset.
//!
//! ```text
//! saved offset 100 -> write through 200 -> crash
//! reopen at 100    -> rewrite same range -> record 200
//! ```
//!
//! Recording 200 first could leave a permanent hole. Rewriting an
//! unconfirmed suffix is safe because it is still in private staging.

use super::{
    capture,
    crypto::{self, Header, Packet},
    state::Store,
    Result,
};
use rusqlite::{params, OptionalExtension};
use std::fs::{self, File};

fn append(store: &Store, h: &Header, data: &[u8]) -> Result<bool> {
    let db = &store.db;
    if h.offset == 0 {
        db.execute(
            "INSERT INTO partial VALUES (?1,?2,?3,?4,?5,0)",
            params![h.transfer, h.name, h.base, h.hash, h.size],
        )?;
    }
    let next = h.offset + data.len() as u64;
    if db.execute(
        "UPDATE partial SET offset=?7 WHERE transfer=?1 AND name=?2
         AND base=?3 AND hash=?4 AND size=?5 AND offset=?6",
        params![h.transfer, h.name, h.base, h.hash, h.size, h.offset, next],
    )? != 1
    {
        return Err("Out-of-order media chunk.".into());
    }
    if h.hash.is_empty() {
        return Ok(true);
    }
    let part = store.private.join(format!("{}.part", h.transfer));
    let object = store.private.join(&h.hash);
    // The file can be one chunk ahead of SQLite after a crash. Replay at
    // exactly the committed offset. Never create a sparse file across a gap.
    if !part.try_exists()?
        && next == h.size
        && object.try_exists()?
        && capture::hash(&mut File::open(&object)?)? == h.hash
    {
        return Ok(true);
    }
    super::staging::append(&part, h.offset, data)?;
    if next < h.size {
        return Ok(false);
    }
    if capture::hash(&mut File::open(&part)?)? != h.hash {
        // A damaged prefix can have the expected length. Retrying just
        // this final chunk would reuse it forever. Remove only the staging
        // file. SQLite rolls back this packet, so repair sees the missing
        // prefix and can fetch it using the existing chunk receipts.
        fs::remove_file(part)?;
        return Err("Media checksum mismatch.".into());
    }
    fs::rename(part, object)?;
    Ok(true)
}

// A disk failure and an unreadable packet require different responses.
// An I/O error can go away on retry. If the next encrypted piece cannot
// be opened, repeating it forever only burns bandwidth. Return a distinct
// outcome so both hosts can pause at exactly that position.
pub enum Outcome {
    Applied,
    InvalidPacket,
}

pub fn apply(store: &Store, cursor: i64, packet: Packet) -> Result<Outcome> {
    let tx = store.db.unchecked_transaction()?;
    let last = store.cursor()?;
    if cursor <= last
        && tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM received WHERE id=?1 AND cursor=?2)",
            params![packet.id, cursor],
            |r| r.get::<_, bool>(0),
        )?
    {
        let outcome = super::repair::replay(store, cursor, last, &packet)?;
        tx.commit()?;
        return Ok(outcome);
    }
    if cursor != last + 1 {
        return Err("Missing media change.".into());
    }
    // The packet ID may still match our history fingerprint after a
    // single byte of the body changes. Verify the bytes before writing
    // anything, including the acknowledgement of our own upload.
    //
    //   position 41   valid picture    -> installed, safe to display
    //   position 42   unreadable audio -> keep cursor 41, keep queue
    //   position 43   our own upload   -> still waiting for its echo
    //
    // Only this check depends entirely on the key and the packet. A
    // missing local .part file or failed disk write below is a different
    // problem. Don't tell the operator to repair the relay for those.
    let Ok((h, data)) = crypto::open(&store.key, &packet) else {
        return Ok(Outcome::InvalidPacket);
    };
    tx.execute(
        "INSERT INTO received VALUES(?1,?2)",
        params![packet.id, cursor],
    )?;
    tx.execute(
        "DELETE FROM outbox WHERE id=?1 AND body=?2 AND seq=(SELECT min(seq) FROM outbox WHERE name=?3)",
        params![packet.id, packet.body,h.name],
    )?;
    if tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM outbox WHERE id=?1)",
        [&packet.id],
        |r| r.get::<_, bool>(0),
    )? {
        return Err("Unexpected media acknowledgement.".into());
    }
    if append(store, &h, &data)? {
        // Collection and attachment changes have independent clocks.
        // The sender may have checked every local note correctly and
        // still missed a reference written offline on another device.
        //
        //   media: A -> B or delete A   (no competing file edit)
        //   notes:       offline note using A -> reaches us later
        //
        // Record the prior digest before advancing confirmed. Conflicting
        // changes already have a record below. An untouched remote seed
        // has only a promise of bytes. Publish its history entry only
        // after the private download verifies the entire file.
        // Use the server-ordered predecessor. A device that added a file
        // before its first download has an empty base, even if a different
        // recording was already confirmed under the same name.
        let previous: Option<String> = tx
            .query_row(
                "SELECT confirmed FROM files WHERE name=?1 AND confirmed!='' AND confirmed!=?2",
                params![h.name, h.hash],
                |row| row.get(0),
            )
            .optional()?;
        if let Some(previous) = previous {
            super::seed_queue::archive(store, cursor, &h.name, &previous)?;
            if previous == h.base {
                tx.execute(
                    "INSERT INTO removed_versions SELECT ?1,?2,?3
                     WHERE NOT EXISTS(SELECT 1 FROM archived_seed WHERE cursor=?1)",
                    params![cursor, h.name, previous],
                )?;
            }
        }
        // The first completed change supersedes the pairing baseline.
        // A pending recovery now owns its own copy of the manifest.
        super::seed::discard(store, &h.name)?;
        tx.execute("DELETE FROM seed_fallback WHERE name=?1", [&h.name])?;
        tx.execute("DELETE FROM partial_seek WHERE transfer=?1", [&h.transfer])?;
        tx.execute("DELETE FROM partial WHERE transfer=?1", [h.transfer])?;
        tx.execute(
            "INSERT OR IGNORE INTO files VALUES(?1,'',NULL,'')",
            [&h.name],
        )?;
        // Completion order determines the visible version. Preserve competing
        // bytes by digest even when the local overlay is still being sent.
        tx.execute(
            "INSERT INTO conflicts SELECT ?1,name,confirmed,?3 FROM files
             WHERE name=?2 AND confirmed!=?4 AND confirmed!=?3",
            params![cursor, h.name, h.hash, h.base],
        )?;
        tx.execute(
            "UPDATE files SET confirmed=?2 WHERE name=?1",
            params![h.name, h.hash],
        )?;
        // Keep an early, verified copy visible across older replacements
        // and tombstones. All history still advances in server order.
        tx.execute(
            "DELETE FROM previews WHERE name=?1 AND through<=?2",
            params![h.name, cursor],
        )?;
        tx.execute(
            "INSERT OR REPLACE INTO install SELECT ?1,?2 WHERE NOT EXISTS(SELECT 1 FROM previews WHERE name=?1)",
            params![h.name,h.hash],
        )?;
    } else {
        // Save the position immediately BEFORE this piece. On a later
        // read from that position the relay will send the piece again.
        tx.execute(
            "INSERT INTO partial_seek SELECT ?1,?2,cursor,digest FROM orbit_checkpoint",
            params![h.transfer, h.offset],
        )?;
    }
    // One media chunk has just one ID. The final chunk may publish the
    // whole recording but still advances by exactly one position. Forget
    // the early read's promise once replay has covered its entire prefix.
    crate::checkpoint::Stream::Media.advance(&tx, cursor, &packet.id, &packet.id)?;
    tx.execute("DELETE FROM preview_receipt WHERE cursor<=?1", [cursor])?;
    tx.commit()?;
    Ok(Outcome::Applied)
}
