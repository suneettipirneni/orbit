//! Move a frozen prefix of a packed attachment log into object storage.
//! Only the bytes move. SQLite still decides ordering, retry identity,
//! page boundaries and which transfer a preview belongs to.
//!
//! ```text
//! private restore       live relay                offline backup
//! packed bytes -> PUT -> cursor + digest -> GET -> packed bytes
//!                        new writes stay inline
//! ```
//!
//! A failed restore leaves the original backup usable. A failed backup
//! never changes the live relay. Neither operation awaits a bucket while
//! holding the live writer lock.

use super::Log;
use crate::{
    blob::{BlobHistory, BlobStore},
    protocol::{Entry, Page},
};
use http::StatusCode;
use rusqlite::{params, Connection, Error::InvalidQuery};
use std::{io, time::Duration};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

impl Log {
    pub fn has_external_media(copy: &Connection) -> rusqlite::Result<bool> {
        copy.table_exists(None, "media_blobs")
    }

    /// Only for a private packed media copy before publishing the restore.
    /// Keep memory bounded to a single packet. Read back each upload before
    /// replacing the local bytes, including when a provider accepts a retry.
    pub async fn offload_media(
        copy: &mut Connection,
        store: &BlobStore,
        history: &BlobHistory,
    ) -> Result<()> {
        if !copy.table_exists(None, "media_parts")? || !super::packing::packed(copy)? {
            return Err(InvalidQuery.into());
        }
        let tx = copy.transaction()?;
        tx.execute_batch(
            "CREATE TABLE media_blobs(
            cursor INTEGER PRIMARY KEY, digest TEXT NOT NULL, size INTEGER NOT NULL
        ) STRICT;",
        )?;
        let head = Self::backup_position(&tx)?;
        // Keep tiny packets inline. A page of small deletions should
        // never require hundreds of round trips to object storage.
        let sql = "SELECT payload FROM changes WHERE cursor=?1 AND length(payload)>=?2";
        let mut select = tx.prepare(sql)?;
        for cursor in 1..=head {
            use rusqlite::OptionalExtension;
            let bytes: Option<Vec<u8>> = select
                .query_row(params![cursor, history.offload_from_bytes], |r| r.get(0))
                .optional()?;
            let Some(bytes) = bytes else { continue };
            let size = bytes.len();
            let id = store.put(bytes).await?;
            store.get(&id).await?;
            tx.execute(
                "INSERT INTO media_blobs VALUES(?1,?2,?3)",
                params![cursor, id, size],
            )?;
            tx.execute("UPDATE changes SET payload=x'' WHERE cursor=?1", [cursor])?;
        }
        drop(select);
        tx.commit()?;
        copy.execute_batch("VACUUM")?;
        Ok(())
    }

    /// Backups must be portable to a host without bucket credentials.
    pub async fn hydrate_media(copy: &mut Connection, store: &BlobStore) -> Result<()> {
        let tx = copy.transaction()?;
        {
            let mut stmt = tx.prepare("SELECT cursor,digest,size FROM media_blobs")?;
            let mut rows = stmt.query([])?;
            while let Some(row) = rows.next()? {
                let cursor: i64 = row.get(0)?;
                let id: String = row.get(1)?;
                let size: usize = row.get(2)?;
                let bytes = store.get(&id).await?;
                if bytes.len() != size
                    || tx.execute(
                        "UPDATE changes SET payload=?1 WHERE cursor=?2 AND length(payload)=0",
                        params![bytes, cursor],
                    )? != 1
                {
                    return Err(io::Error::from(io::ErrorKind::InvalidData).into());
                }
            }
        }
        // An empty payload is the placeholder left by offload. If a
        // reference disappeared, sealing this backup would lose bytes.
        if tx
            .prepare("SELECT 1 FROM changes WHERE length(payload)=0")?
            .exists([])?
        {
            return Err(InvalidQuery.into());
        }
        tx.execute_batch("DROP TABLE media_blobs")?;
        tx.commit()?;
        Ok(())
    }
}

/// This type cannot be serialized. Only a resolved page can cross the
/// wire. The private '@' prefix cannot occur in valid hexadecimal bodies.
pub struct PendingPage(pub(super) Page);

impl PendingPage {
    fn needs_blobs(&self) -> bool {
        self.0.changes.iter().chain(&self.0.preview).any(|entry| {
            entry
                .body
                .as_ref()
                .is_some_and(|body| body.starts_with('@'))
        })
    }

    pub fn into_local(self) -> std::result::Result<Page, Self> {
        if self.needs_blobs() {
            return Err(self);
        }
        Ok(self.0)
    }

    /// Resolve the ordered rows and the optional lookahead concurrently.
    /// The host sets the preview budget independently of its request timeout.
    /// Dropping the timed-out future cancels its GET without a background job.
    ///
    /// ```text
    /// ordered   |------------verified----------| -> send page
    /// preview   |----budget----x                    without preview
    /// ```
    ///
    /// Discard the whole preview if even one part is missing. The client
    /// will still receive those rows when its ordered cursor reaches them.
    pub async fn resolve(
        mut self,
        store: &BlobStore,
        preview_budget: Duration,
    ) -> std::result::Result<Page, StatusCode> {
        let ordered = resolve_entries(&mut self.0.changes, store);
        let preview = resolve_entries(&mut self.0.preview, store);
        let (required, optional) =
            tokio::join!(ordered, tokio::time::timeout(preview_budget, preview));
        required?;
        if !matches!(optional, Ok(Ok(()))) {
            self.0.preview.clear();
        }
        Ok(self.0)
    }
}

async fn resolve_entries(
    entries: &mut [Entry],
    store: &BlobStore,
) -> std::result::Result<(), StatusCode> {
    for entry in entries {
        if let Some(id) = entry
            .body
            .as_deref()
            .and_then(|body| body.strip_prefix('@'))
        {
            entry.body = Some(hex::encode(
                store.get(id).await.map_err(|_| StatusCode::BAD_GATEWAY)?,
            ));
        }
    }
    Ok(())
}
