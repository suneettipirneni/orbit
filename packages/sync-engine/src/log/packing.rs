//! Lossless storage compaction for a private, verified restore. Nothing
//! expires here. A device can still request position zero, or retry the
//! very last upload whose response disappeared before the backup.
//!
//! ```text
//!     old row                 packed row                  reader
//!     "01ff" (4 bytes) --->   0x01ff (2 bytes)  --->      "01ff"
//!        |                        |                          |
//!        +------- compare ID, position and exact text --------+
//! ```
//!
//! A virtual column reconstructs the wire representation on demand.
//! Existing reads, preview queries and retry checks see the same body.
//! Future appends use the physical column. Changing the representation
//! never changes the bytes an encrypted operation authenticates.

use super::{checkpoint, Log};
use crate::{fragments, protocol::valid_hex};
use rusqlite::{
    functions::FunctionFlags, Connection, Error::InvalidQuery, Result, TransactionBehavior,
};

pub(super) fn packed(db: &Connection) -> Result<bool> {
    db.query_row(
        "SELECT EXISTS(SELECT 1 FROM pragma_table_xinfo('changes') WHERE name='payload')",
        [],
        |r| r.get(0),
    )
}

// A live log never changes its own storage format. Select the writer
// once and expose one read layout to the pager. Counting the encoded
// bytes from the physical column avoids expanding a large upload just
// to omit it again in a compact acknowledgement.
#[derive(Clone, Copy)]
pub(super) struct Layout {
    pub expired: i64,
    pub insert: &'static str,
    pub matches: &'static str,
}

fn retry_hash(ctx: &rusqlite::functions::Context<'_>) -> Result<Vec<u8>> {
    use sha2::{Digest, Sha256};
    let bytes = ctx.get_raw(0).as_blob().map_err(|_| InvalidQuery)?;
    Ok(Sha256::digest(bytes).to_vec())
}

impl Layout {
    pub fn open(db: &Connection) -> Result<Self> {
        if db.table_exists(None, "archive_index")? {
            // Compare the original wire bytes where available. For expired
            // IDs, hash the retry in SQLite only when the ID already exists.
            // New uploads retain the ordinary indexed lookup.
            db.prepare("SELECT * FROM temp.restored_changes LIMIT 0")?;
            db.execute_batch(
                "CREATE TEMP VIEW wire_changes AS SELECT * FROM temp.restored_changes;",
            )?;
            let expired = super::archive::floor(db)?;
            let matches = if expired > 0 {
                let flags = FunctionFlags::SQLITE_UTF8;
                db.create_scalar_function("sync_hash", 1, flags, retry_hash)?;
                "SELECT CASE WHEN e.cursor IS NULL THEN c.body=?2 ELSE e.digest=sync_hash(unhex(?2)) END
                 FROM temp.restored_changes c LEFT JOIN expired_packets e USING(cursor) WHERE c.id=?1"
            } else {
                "SELECT body=?2 FROM temp.restored_changes WHERE id=?1"
            };
            Ok(Self {
                expired,
                insert: "INSERT INTO changes(id,payload) VALUES(?1,unhex(?2))",
                matches,
            })
        } else if db.table_exists(None, "media_blobs")? {
            // Preserve the original expanded page budget even when the
            // local row contains only a digest. A retry can be checked
            // locally without waiting for a bucket while SQLite is locked.
            let flags = FunctionFlags::SQLITE_UTF8;
            db.create_scalar_function("sync_hash", 1, flags, retry_hash)?;
            db.execute_batch("CREATE TEMP VIEW wire_changes AS
                SELECT cursor,id,CASE WHEN b.cursor IS NULL THEN c.body ELSE '@'||b.digest END AS body,
                    2*coalesce(b.size,octet_length(c.payload)) AS wire_size
                FROM changes c LEFT JOIN media_blobs b USING(cursor)")?;
            Ok(Self {
                expired: 0,
                insert: "INSERT INTO changes(id,payload) VALUES(?1,unhex(?2))",
                matches: "SELECT CASE WHEN b.cursor IS NULL THEN c.payload=unhex(?2)
                    ELSE unhex(b.digest)=sync_hash(unhex(?2)) END
                    FROM changes c LEFT JOIN media_blobs b USING(cursor) WHERE c.id=?1",
            })
        } else if packed(db)? {
            db.execute_batch(
                "CREATE TEMP VIEW wire_changes AS
                SELECT cursor,id,body,2*octet_length(payload) AS wire_size FROM main.changes",
            )?;
            Ok(Self {
                expired: 0,
                insert: "INSERT INTO changes(id,payload) VALUES(?1,unhex(?2))",
                matches: "SELECT payload=unhex(?2) FROM changes WHERE id=?1",
            })
        } else {
            db.execute_batch(
                "CREATE TEMP VIEW wire_changes AS
                SELECT cursor,id,body,octet_length(body) AS wire_size FROM main.changes",
            )?;
            Ok(Self {
                expired: 0,
                insert: "INSERT INTO changes(id,body) VALUES(?1,?2)",
                matches: "SELECT body=?2 FROM changes WHERE id=?1",
            })
        }
    }
}

impl Log {
    /// Call on an isolated copy after checking the backup seal and before
    /// publishing the restored directory. The original is never opened by
    /// this operation. Requires room for a second table and SQLite VACUUM.
    pub fn pack_snapshot(copy: &mut Connection) -> Result<i64> {
        let tx = copy.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let head = Self::backup_position(&tx)?;
        verify_chain(&tx, head)?;
        if !packed(&tx)? {
            tx.execute_batch(
                "CREATE TABLE packed_changes(
                    cursor INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL,
                    payload BLOB NOT NULL,
                    body TEXT GENERATED ALWAYS AS (lower(hex(payload))) VIRTUAL
                 ) STRICT;
                 INSERT INTO packed_changes(cursor,id,payload)
                    SELECT cursor,id,unhex(body) FROM changes ORDER BY cursor;",
            )?;
            // unhex also accepts uppercase. Require an exact round trip
            // before discarding even this private copy of the old table.
            let mut difference = tx.prepare(
                "SELECT 1 FROM changes c LEFT JOIN packed_changes p USING(cursor)
                    WHERE c.id IS NOT p.id OR c.body IS NOT p.body",
            )?;
            if difference.exists([])? {
                return Err(InvalidQuery);
            }
            drop(difference);
            tx.execute_batch("DROP TABLE changes; ALTER TABLE packed_changes RENAME TO changes;")?;
        }
        tx.commit()?;
        // Reclaim the old table's pages before the restored log is
        // measured against its host's database growth limit.
        copy.execute_batch("VACUUM")?;
        Ok(head)
    }
}

// The backup seal covers ciphertext and verdicts. Independently verify
// the receipt chain devices use when reconnecting. The final fragment
// of an import contributes both a physical ID and a logical ID, whereas
// media bytes are opaque even if they happen to begin with that marker.
fn verify_chain(db: &Connection, head: i64) -> Result<()> {
    let collection = db.table_exists(None, "collection_format")?;
    let mut previous = [0_u8; 32];
    let mut cursor = 0;
    let source = if super::archive::floor(db)? > 0 {
        "(SELECT cursor,id,coalesce(e.prefix,c.body) AS body FROM temp.restored_changes c
          LEFT JOIN expired_packets e USING(cursor))"
    } else if db.table_exists(None, "archive_index")? {
        "temp.restored_changes"
    } else {
        "main.changes"
    };
    let mut stmt = db.prepare(&format!(
        "SELECT cursor,id,substr(body,1,?1),verdict,digest FROM {source}
         LEFT JOIN decisions USING(cursor) LEFT JOIN checkpoints USING(cursor)
         ORDER BY cursor"
    ))?;
    let mut rows = stmt.query([if collection { fragments::ID } else { 0 }])?;
    while let Some(row) = rows.next()? {
        cursor += 1;
        let wire: String = row.get(1)?;
        let prefix: String = row.get(2)?;
        let verdict: Option<String> = row.get(3)?;
        let digest: Vec<u8> = row.get(4)?;
        previous = checkpoint::advance(&previous, &wire, &prefix, verdict.as_deref())?;
        if row.get::<_, i64>(0)? != cursor
            || wire.len() != 24
            || !valid_hex(&wire)
            || digest != previous
        {
            return Err(InvalidQuery);
        }
    }
    if cursor != head
        || !db.query_row(
            "SELECT digest=zeroblob(32) FROM checkpoints WHERE cursor=0",
            [],
            |r| r.get::<_, bool>(0),
        )?
    {
        return Err(InvalidQuery);
    }
    Ok(())
}
