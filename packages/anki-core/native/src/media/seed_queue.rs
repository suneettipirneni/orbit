//! A deletion may arrive while a new device has only the first chunk.
//! Keep the authenticated manifest and its partial file together. The
//! same download can now finish without ever restoring the deleted path.
//!
//!   initial -------- verified digest -------> install
//!      |
//!      +-- ordered delete --> archived_seed --> removed_versions
//!                               (private)       (field history)
//!
//! Keeping the queues separate also protects a profile opened by a build
//! that only understands initial downloads. It cannot install a deleted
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
            Self::Live => db.execute("INSERT INTO install VALUES(?1,?2)", params![name,hash])?,
            Self::Archive => db.execute(
                "INSERT INTO removed_versions SELECT cursor,name,hash FROM archived_seed WHERE name=?1 AND hash=?2",
                params![name,hash],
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
pub(super) fn archive(db: &Connection, cursor: i64, name: &str, base: &str) -> Result<()> {
    let moved = db.execute(
        "INSERT INTO archived_seed(name,hash,size,chunks,next,position,offset,failures,cursor)
         SELECT name,hash,size,chunks,next,position,offset,failures,?1 FROM initial
         WHERE name=?2 AND hash=?3 AND EXISTS(
           SELECT 1 FROM files WHERE name=?2 AND confirmed=?3
         )",
        params![cursor, name, base],
    )?;
    if moved == 1 {
        db.execute("DELETE FROM initial WHERE name=?1", [name])?;
    }
    Ok(())
}
