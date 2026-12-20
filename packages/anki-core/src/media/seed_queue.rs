//! A change can supersede a file after just one chunk has arrived.
//! Keep the authenticated manifest and its partial file together. The
//! same download can now finish without touching the newer working file.
//!
//!   initial -------- verified digest -------> install
//!      |
//!      +-- replace/delete --> archived_seed --> removed_versions
//!                               (private)       (field history)
//!                                  ^
//!   seed_fallback -- original lost before local archival
//!
//! Keeping the queues separate also protects a profile opened by a build
//! that only understands initial downloads. It cannot install an obsolete
//! seed. The only SQL identifiers below come from this closed enum.

use rusqlite::{params, Connection, OptionalExtension, Result};

#[derive(Clone, Copy, PartialEq)]
pub(super) enum Queue {
    Live,
    Archive,
}

impl Queue {
    pub(super) fn table(self) -> &'static str {
        match self {
            Self::Live => "initial",
            Self::Archive => "archived_seed",
        }
    }

    // Resolve at response time. A deletion might have moved the checkpoint
    // during the request, or an edit might have discarded it altogether.
    pub(super) fn lookup(db: &Connection, id: &str) -> Result<Option<Self>> {
        db.query_row(
            "SELECT 0 FROM initial WHERE next=?1
             UNION ALL SELECT 1 FROM archived_seed WHERE next=?1",
            [id],
            |row| {
                Ok(if row.get::<_, bool>(0)? {
                    Self::Archive
                } else {
                    Self::Live
                })
            },
        )
        .optional()
    }

    pub(super) fn finish(self, db: &Connection, name: &str, hash: &str) -> Result<()> {
        match self {
            Self::Live => db.execute("INSERT INTO install VALUES(?1,?2)", params![name, hash])?,
            // A competing edit already has a history row with both digests.
            // Finishing its download must not add a second picker entry.
            Self::Archive => db.execute(
                "INSERT INTO removed_versions SELECT cursor,name,hash FROM archived_seed
                 WHERE name=?1 AND hash=?2 AND cursor NOT IN (SELECT cursor FROM conflicts)",
                params![name, hash],
            )?,
        };
        db.execute(
            &format!("DELETE FROM {} WHERE name=?1", self.table()),
            [name],
        )?;
        Ok(())
    }
}

// Run inside the transaction advancing the ordered media cursor. If it
// rolls back, the original queue still owns the exact same partial file.
pub(super) fn archive(
    store: &super::state::Store,
    cursor: i64,
    name: &str,
    previous: &str,
) -> Result<()> {
    let db = &store.db;
    let moved = db.execute(
        "INSERT INTO archived_seed(name,hash,size,chunks,next,position,offset,failures,cursor)
         SELECT name,hash,size,chunks,next,position,offset,failures,?1 FROM initial
         WHERE name=?2 AND hash=?3",
        params![cursor, name, previous],
    )?;
    if moved == 1 {
        // Two filenames can share one private object. If the full bytes
        // already verify, leave the live row for seed::retire to release
        // its prefix after commit. On any read error keep the download.
        if super::archive::reusable(store, previous).unwrap_or(false) {
            db.execute("DELETE FROM archived_seed WHERE name=?1", [name])?;
        } else {
            db.execute("DELETE FROM initial WHERE name=?1", [name])?;
        }
        return Ok(());
    }

    // The publisher and devices that downloaded at pairing already had
    // the file. Prefer a verified private or working copy. Finder may
    // have removed the only working copy before the first media scan.
    // In that case recover privately from the original encrypted chunks.
    let fallback = db.query_row(
        "SELECT EXISTS(SELECT 1 FROM seed_fallback WHERE name=?1 AND hash=?2)",
        params![name, previous],
        |row| row.get::<_, bool>(0),
    )?;
    if fallback && super::archive::retain(store, name, previous).is_err() {
        db.execute(
            "INSERT INTO archived_seed(name,hash,size,chunks,next,position,offset,failures,cursor)
             SELECT name,hash,size,chunks,coalesce(next,json_extract(chunks,'$[0]')),
                    coalesce(position,0),coalesce(offset,0),0,?2
             FROM seed_fallback LEFT JOIN seed_prefix USING(name) WHERE name=?1",
            params![name, cursor],
        )?;
    }
    Ok(())
}
