//! Report the logical SQLite size, including indexes and reusable pages.
//! A WAL can hold newer pages than the main file. Counting file lengths
//! would miss some changes or double-count a page that exists in both.
//! This is the same unit as the configured per-stream growth limits.
//! It excludes temporary files, registry storage and seed objects.

use super::{storage_error, Log};
use axum::http::StatusCode;
use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Usage {
    cursor: i64,
    database_bytes: u64,
}

impl Log {
    pub fn usage(&self) -> Result<Usage, StatusCode> {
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
        Ok(Usage {
            cursor: self.head.borrow().cursor,
            database_bytes: bytes,
        })
    }
}
