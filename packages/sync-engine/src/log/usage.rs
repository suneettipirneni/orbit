//! Report the logical SQLite size, including indexes and reusable pages.
//! A WAL can hold newer pages than the main file. Counting file lengths
//! would miss some changes or double-count a page that exists in both.
//! This is the same unit as the configured per-stream growth limits.
//! It excludes temporary files, registry storage and seed objects.

use super::{checkpoint, storage_error, Log};
use http::StatusCode;
use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Usage {
    cursor: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    checkpoint: Option<String>,
    database_bytes: u64,
}

impl Log {
    pub fn usage(&self) -> Result<Usage, StatusCode> {
        self.measure(false)
    }

    /// Cutover checks need to distinguish two branches at the same
    /// position. Ordinary diagnostic reports omit history fingerprints.
    pub fn usage_with_checkpoint(&self) -> Result<Usage, StatusCode> {
        self.measure(true)
    }

    fn measure(&self, include_checkpoint: bool) -> Result<Usage, StatusCode> {
        // The writer publishes head while holding this same mutex. This
        // makes the two numbers agree without enumerating log entries.
        let db = self
            .db
            .lock()
            .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?;
        let bytes = db
            .query_row(
                "SELECT page_count * page_size FROM pragma_page_count(), pragma_page_size()",
                [],
                |row| row.get(0),
            )
            .map_err(storage_error)?;
        // Equal positions can describe different histories after a restore.
        // Pin the receipt under the same writer lock as the reported cursor.
        let cursor = self.head.borrow().cursor;
        let checkpoint = if include_checkpoint {
            Some(hex::encode(
                checkpoint::at(&db, cursor).map_err(storage_error)?,
            ))
        } else {
            None
        };
        Ok(Usage {
            cursor,
            checkpoint,
            database_bytes: bytes,
        })
    }
}
