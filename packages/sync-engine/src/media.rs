//! Optional routing hints for the existing encrypted media log. A lookup
//! never moves a cursor or authorizes a write. Old peers omit both headers.
//!
//! The current view can need a file far beyond the next ordered page.
//! The client sends opaque labels to find candidates without sharing content.
//!
//! ```text
//! ordered page  [41 ... 56] ---------> durable replay
//! preview                      [92] -> verify locally, keep cursor 56
//! ```
//!
//! An unusable preview costs latency only. A client must still process
//! 57 through 92 in order, including replacements and deletions.

use crate::{
    log::storage_error,
    protocol::{valid_hex, Entry},
};
use http::{HeaderMap, StatusCode};
use rusqlite::{params, Connection, OptionalExtension};

const LABEL: usize = 32;
const TRANSFER: usize = 24;
const WIDTH: usize = LABEL + TRANSFER + 1;
const MAX_PARTS: usize = 8;
const MAX_PART_BYTES: usize = 128 * 1024;
pub(crate) const MAX_PREVIEW_BYTES: usize = MAX_PARTS * MAX_PART_BYTES;

#[derive(Default)]
pub struct Hints {
    entries: String,
    wants: String,
}

impl Hints {
    pub fn parse(headers: &HeaderMap, count: usize) -> Result<Self, StatusCode> {
        let read = |name| -> Result<String, StatusCode> {
            let Some(value) = headers.get(name) else {
                return Ok(String::new());
            };
            let raw = value.to_str().map_err(|_| StatusCode::BAD_REQUEST)?;
            if !valid_hex(raw) {
                return Err(StatusCode::BAD_REQUEST);
            }
            Ok(raw.to_owned())
        };
        let entries = read("orbit-media-index")?;
        let wants = read("orbit-media-want")?;
        if (!entries.is_empty()
            && (count.checked_mul(WIDTH) != Some(entries.len())
                || entries
                    .as_bytes()
                    .as_chunks::<WIDTH>()
                    .0
                    .iter()
                    .any(|part| !matches!(part[WIDTH - 1], b'0' | b'1'))))
            || wants.len() > 8 * LABEL
            || wants.len() % LABEL != 0
        {
            return Err(StatusCode::BAD_REQUEST);
        }
        Ok(Self { entries, wants })
    }

    pub(crate) fn valid_for(&self, count: usize, media: bool) -> bool {
        (media || self.wants.is_empty())
            && (self.entries.is_empty() || (media && self.entries.len() / WIDTH == count))
    }

    pub(crate) fn record(&self, db: &Connection, i: usize, cursor: i64) -> rusqlite::Result<()> {
        if self.entries.is_empty() {
            // An old sender could have replaced or deleted any filename.
            // Do not offer an older preview across that boundary.
            db.execute(
                "INSERT OR REPLACE INTO media_boundary VALUES(1,?1)",
                [cursor],
            )?;
        } else {
            let part = &self.entries[i * WIDTH..(i + 1) * WIDTH];
            db.execute(
                "INSERT INTO media_parts VALUES(?1,?2,?3,?4)",
                params![
                    cursor,
                    &part[..LABEL],
                    &part[LABEL..WIDTH - 1],
                    part.ends_with('1')
                ],
            )?;
        }
        Ok(())
    }

    // Return one complete small asset ahead of the normal page. A large
    // recording still follows the resumable path, with a bounded response.
    pub(crate) fn preview(
        &self,
        db: &Connection,
        through: i64,
        limit: usize,
    ) -> Result<Vec<Entry>, StatusCode> {
        for start in (0..self.wants.len()).step_by(LABEL) {
            let label = &self.wants[start..start + LABEL];
            let latest: Option<(i64, String)> = db
                .query_row(
                    "SELECT cursor,transfer FROM media_parts
                 WHERE label=?1 AND complete=1 AND cursor>?2
                   AND cursor>coalesce((SELECT cursor FROM media_boundary WHERE singleton=1),0)
                 ORDER BY cursor DESC LIMIT 1",
                    params![label, through],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()
                .map_err(storage_error)?;
            let Some((end, transfer)) = latest else {
                continue;
            };
            let mut stmt = db
                .prepare_cached(
                    "SELECT cursor,id,body,wire_size FROM media_parts JOIN wire_changes USING(cursor)
                 WHERE label=?1 AND transfer=?2 AND cursor<=?3 ORDER BY cursor LIMIT ?4",
                )
                .map_err(storage_error)?;
            let mut rows = stmt
                .query(params![label, transfer, end, MAX_PARTS + 1])
                .map_err(storage_error)?;
            // Each candidate gets a fresh budget. Skip a large recording
            // without starving a smaller image requested on the same page.
            let mut remaining = limit;
            let mut entries = Vec::new();
            while let Some(row) = rows.next().map_err(storage_error)? {
                // wire_size counts two hex digits per sealed byte, even
                // when the body is just a reference to a remote object.
                let bytes = row.get::<_, usize>(3).map_err(storage_error)?.div_ceil(2);
                if entries.len() == MAX_PARTS || bytes > MAX_PART_BYTES || bytes > remaining {
                    entries.clear();
                    break;
                }
                remaining -= bytes;
                let body: String = row.get(2).map_err(storage_error)?;
                entries.push(Entry {
                    cursor: row.get(0).map_err(storage_error)?,
                    id: row.get(1).map_err(storage_error)?,
                    body: Some(body),
                    echo: None,
                    verdict: None,
                });
            }
            if !entries.is_empty() {
                return Ok(entries);
            }
        }
        Ok(Vec::new())
    }
}

pub(crate) fn install(db: &Connection) -> rusqlite::Result<()> {
    db.execute_batch("CREATE TABLE IF NOT EXISTS media_parts(
        cursor INTEGER PRIMARY KEY, label TEXT NOT NULL, transfer TEXT NOT NULL, complete INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS completed_media ON media_parts(label,cursor) WHERE complete=1;
    CREATE INDEX IF NOT EXISTS media_transfer ON media_parts(label,transfer,cursor);
    CREATE TABLE IF NOT EXISTS media_boundary(singleton INTEGER PRIMARY KEY, cursor INTEGER NOT NULL) STRICT;")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unknown_uploads_hide_earlier_previews() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch("CREATE TABLE changes(cursor INTEGER PRIMARY KEY,id TEXT,body TEXT); CREATE VIEW wire_changes AS SELECT *,length(body) AS wire_size FROM changes;
            INSERT INTO changes VALUES(1,'first','ciphertext'),(2,'legacy','other'),(3,'new','replacement');").unwrap();
        install(&db).unwrap();
        let label = "a".repeat(LABEL);
        let indexed = |id| Hints {
            entries: format!("{label}{id:024x}1"),
            wants: label.clone(),
        };
        let old = indexed(1);
        old.record(&db, 0, 1).unwrap();
        assert_eq!(
            old.preview(&db, 0, MAX_PREVIEW_BYTES).unwrap()[0].id,
            "first"
        );
        Hints::default().record(&db, 0, 2).unwrap();
        assert!(old.preview(&db, 0, MAX_PREVIEW_BYTES).unwrap().is_empty());
        indexed(2).record(&db, 0, 3).unwrap();
        assert_eq!(old.preview(&db, 0, MAX_PREVIEW_BYTES).unwrap()[0].id, "new");
        assert!(old.preview(&db, 3, MAX_PREVIEW_BYTES).unwrap().is_empty());
    }

    #[test]
    fn a_preview_never_returns_only_the_first_parts_of_a_large_asset() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch("CREATE TABLE changes(cursor INTEGER PRIMARY KEY,id TEXT,body TEXT); CREATE VIEW wire_changes AS SELECT *,length(body) AS wire_size FROM changes;")
            .unwrap();
        install(&db).unwrap();
        let label = "a".repeat(LABEL);
        let transfer = "b".repeat(TRANSFER);
        let mut hints = Hints {
            wants: label.clone(),
            ..Hints::default()
        };
        for index in 0..=MAX_PARTS {
            let cursor = index as i64 + 1;
            db.execute("INSERT INTO changes VALUES(?1,?1,'body')", [cursor])
                .unwrap();
            let final_part = u8::from(index == MAX_PARTS);
            hints.entries = format!("{label}{transfer}{final_part}");
            hints.record(&db, 0, cursor).unwrap();
        }
        assert!(hints.preview(&db, 0, MAX_PREVIEW_BYTES).unwrap().is_empty());
    }

    #[test]
    fn preview_counts_all_parts_and_skips_to_the_next_requested_file() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch("CREATE TABLE wire_changes(cursor INTEGER PRIMARY KEY,id TEXT,body TEXT,wire_size INTEGER);
            INSERT INTO wire_changes VALUES(1,'start','abcd',4),(2,'end','1234',4),(3,'small','012345',6);").unwrap();
        install(&db).unwrap();
        let first = "a".repeat(LABEL);
        let next = "b".repeat(LABEL);
        let hints = Hints {
            entries: format!("{first}{0:024x}0{first}{0:024x}1{next}{1:024x}1", 1, 2),
            wants: first + &next,
        };
        for index in 0..3 {
            hints.record(&db, index, index as i64 + 1).unwrap();
        }
        // Both parts individually fit three bytes. Together they need four.
        assert_eq!(hints.preview(&db, 0, 4).unwrap().len(), 2);
        let smaller = hints.preview(&db, 0, 3).unwrap();
        assert_eq!(smaller.len(), 1);
        assert_eq!(smaller[0].id, "small");
        assert!(hints.preview(&db, 0, 2).unwrap().is_empty());
    }

    #[test]
    fn invalid_labels_and_misaligned_indices_fail_closed() {
        let mut headers = HeaderMap::new();
        headers.insert("orbit-media-want", "private.png".parse().unwrap());
        assert!(Hints::parse(&headers, 1).is_err());
        headers.insert("orbit-media-want", "c".repeat(LABEL * 9).parse().unwrap());
        assert!(Hints::parse(&headers, 1).is_err());
        headers.remove("orbit-media-want");
        headers.insert("orbit-media-index", "0".repeat(WIDTH).parse().unwrap());
        assert!(Hints::parse(&headers, 1).is_ok());
        assert!(Hints::parse(&headers, 2).is_err());
        headers.insert("orbit-media-index", "a".repeat(WIDTH).parse().unwrap());
        assert!(Hints::parse(&headers, 1).is_err());
    }
}
