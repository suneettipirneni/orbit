//! Read ordered deltas through the exact checkpoint established by the
//! write transaction. A compact reply never needs the newly stored bodies.
//!
//! A compact page may contain another device's work before our uploads.
//!
//! ```text
//! caller cursor    previous head   through
//!      |                 |            |
//!      +-- peer -- retry +-- A --- B -+
//!           body   echo     echo  echo
//! ```
//!
//! A retry in the old prefix qualifies only by exact membership in the
//! submitted IDs. New rows all belong to this exchange because the writer
//! still owns the lock. Releasing it earlier requires preserving both bounds.

use super::{append::Commit, checkpoint, storage_error};
use crate::{
    media::Hints,
    protocol::{Entry, Exchange, Page, Window},
};
use http::StatusCode;
use rusqlite::{params, Connection};
use std::collections::HashSet;

const PAGE: usize = 256 * 1024;

// Build a reply only after the whole batch has passed the byte-for-byte
// retry check. A matching ID from an earlier request is insufficient to
// omit its body. Only this request proves the caller still has the bytes.
pub(super) fn response(
    db: &Connection,
    collection: bool,
    request: &Exchange,
    window: Window,
    hints: &Hints,
    preview_bytes: usize,
    committed: Commit,
) -> Result<Page, StatusCode> {
    let through = committed.through;
    let compact = matches!(window, Window::Delta);
    let submitted = if compact {
        request
            .packets
            .iter()
            .map(|packet| packet.id.as_str())
            .collect()
    } else {
        HashSet::new()
    };
    let changes = read(
        db,
        request.cursor,
        through,
        window,
        collection,
        Echoes {
            previous_head: committed.previous,
            submitted,
        },
    )?;
    let preview = match changes.last() {
        Some(last) if last.cursor < through && preview_bytes > 0 => {
            hints.preview(db, last.cursor, preview_bytes)?
        }
        _ => Vec::new(),
    };
    let end = changes.last().map_or(request.cursor, |entry| entry.cursor);
    let checkpoints = request
        .checkpoint
        .as_ref()
        .map(|_| checkpoint::positions(db, end, through))
        .transpose()
        .map_err(storage_error)?;
    Ok(Page {
        checkpoints,
        encoding: None,
        preview,
        delta: compact.then_some(1),
        head: through,
        changes,
    })
}

struct Echoes<'a> {
    previous_head: i64,
    submitted: HashSet<&'a str>,
}

fn read(
    db: &Connection,
    cursor: i64,
    through: i64,
    window: Window,
    collection: bool,
    echoes: Echoes<'_>,
) -> Result<Vec<Entry>, StatusCode> {
    let compact = matches!(window, Window::Delta);
    // All rows appended between these heads belong to this request.
    // SQLite can compute octet_length from record metadata alone. Keep
    // retries in the older prefix subject to the same exact ID check.
    let bodies_through = if compact {
        echoes.previous_head
    } else {
        through
    };
    let mut stmt = db
        .prepare_cached(
            "SELECT cursor,id,wire_size,verdict,
                CASE WHEN cursor<=?3 THEN body END
         FROM wire_changes LEFT JOIN decisions USING(cursor)
         WHERE cursor>?1 AND cursor<=?2 ORDER BY cursor LIMIT ?4",
        )
        .map_err(storage_error)?;
    let mut rows = stmt
        .query(params![cursor, through, bodies_through, window.limit()])
        .map_err(storage_error)?;
    // Count expanded bytes even for echoes. The client will reconstruct
    // each entry and the same page still needs to fit on the device.
    let mut budget = if compact { PAGE * 2 } else { PAGE };
    let mut bytes = 0;
    let mut changes = vec![];
    while let Some(row) = rows.next().map_err(storage_error)? {
        let size: usize = row.get(2).map_err(storage_error)?;
        if size > 240 * 1024 {
            budget = PAGE;
        }
        if !changes.is_empty() && bytes + size > budget {
            break;
        }
        bytes += size;
        let id: String = row.get(1).map_err(storage_error)?;
        let echo = compact && echoes.submitted.contains(id.as_str());
        let body = if echo {
            None
        } else {
            Some(row.get(4).map_err(storage_error)?)
        };
        changes.push(Entry {
            cursor: row.get(0).map_err(storage_error)?,
            id,
            echo: echo.then_some(true),
            body,
            verdict: if collection {
                Some(
                    row.get::<_, Option<String>>(3)
                        .map_err(storage_error)?
                        .unwrap_or_else(|| "legacy".into()),
                )
            } else {
                None
            },
        });
    }
    Ok(changes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::log::Log;

    #[test]
    fn compact_pages_match_full_reads_at_each_checkpoint() {
        let log = Log::new(
            Connection::open_in_memory().unwrap(),
            crate::authority::fixtures::RULES,
        )
        .unwrap();
        let db = log.db.lock().unwrap();
        let ids: Vec<_> = (1..=7).map(|i| format!("{i:024x}")).collect();
        for (i, id) in ids.iter().enumerate() {
            db.execute(
                "INSERT INTO changes(id,body) VALUES(?1,?2)",
                params![id, format!("{i:02x}").repeat(48 * 1024)],
            )
            .unwrap();
            if i != 0 {
                db.execute(
                    "INSERT INTO decisions VALUES(?1,?2)",
                    params![i + 1, if i == 3 { "conflict" } else { "accepted" }],
                )
                .unwrap();
            }
        }
        // One retry in the old prefix and three fresh appends. A later
        // write is deliberately present beyond this response's head.
        let submitted = [
            ids[1].as_str(),
            ids[3].as_str(),
            ids[4].as_str(),
            ids[5].as_str(),
        ];
        for cursor in 0..=6 {
            let page = |old, submitted| {
                read(
                    &db,
                    cursor,
                    6,
                    Window::Delta,
                    true,
                    Echoes {
                        previous_head: old,
                        submitted,
                    },
                )
                .unwrap()
            };
            let compact = page(3, HashSet::from(submitted));
            let full = page(6, HashSet::new());
            // Even a run of small echo references is bounded by the bytes
            // the device must actually replay, here five 96 KiB bodies.
            assert_eq!(full.len(), (6 - cursor).min(5) as usize);
            assert_eq!(compact.len(), full.len());
            for (a, b) in compact.iter().zip(&full) {
                assert_eq!(a.cursor, b.cursor);
                assert_eq!(a.id, b.id);
                assert_eq!(a.verdict, b.verdict);
                assert!(b.body.is_some());
                if submitted.contains(&a.id.as_str()) {
                    assert_eq!(a.echo, Some(true));
                    assert!(a.body.is_none());
                } else {
                    assert_eq!(a.body, b.body);
                    assert_eq!(a.echo, None);
                }
            }
        }
    }
}
