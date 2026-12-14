//! The two logs live in different SQLite files. Limit their growth
//! independently so a backlog of recordings need not consume the space
//! an operator wants to leave for reviews. A limit is optional.
//!
//! SQLite allocates fixed-size blocks called pages. If a request needs
//! another page after the limit, SQLite raises SQLITE_FULL. This can
//! happen while updating an index, even if the packet itself is tiny.
//!
//!   before     page 1 | page 2 | page 3 | limit
//!   upload     reused space    |        | new index page needed
//!   result     rollback the whole batch | HTTP 507
//!
//! Counting payload bytes alone would miss the cost of the version and
//! checkpoint tables. This bounds the main file, including those tables.
//! It does not reserve free space or cap temporary files, WALs or seeds.

use axum::http::StatusCode;
use rusqlite::{Connection, ErrorCode};
use std::env;

pub(crate) fn configure(
    db: &Connection,
    collection: bool,
) -> Result<(), Box<dyn std::error::Error>> {
    let name = if collection {
        "ORBIT_COLLECTION_MAX_BYTES"
    } else {
        "ORBIT_MEDIA_MAX_BYTES"
    };
    let Some(raw) = env::var_os(name) else {
        return Ok(());
    };
    let bytes = raw
        .to_str()
        .and_then(|s| s.parse::<u64>().ok())
        .filter(|n| *n > 0)
        .ok_or_else(|| format!("{name} requires a positive byte count."))?;
    let effective = limit(db, bytes)?;
    eprintln!("{name} effective database limit: {effective} bytes");
    Ok(())
}

fn limit(db: &Connection, bytes: u64) -> rusqlite::Result<u64> {
    let size: u64 = db.pragma_query_value(None, "page_size", |r| r.get(0))?;
    // Apply the limit after schema initialization. A smaller setting
    // freezes further growth at the existing size. It must never truncate
    // earlier grades or prevent readers from opening a restored database.
    // Zero asks SQLite for its current limit, so request at least one page.
    let pages = (bytes / size).clamp(1, u32::MAX as u64 - 1);
    let effective: u64 = db.pragma_update_and_check(None, "max_page_count", pages, |r| r.get(0))?;
    Ok(effective * size)
}

pub(crate) fn storage_error(e: rusqlite::Error) -> StatusCode {
    let code = e.sqlite_error_code();
    eprintln!("SQLite operation failed: {code:?}");
    // A busy writer can finish by itself. More network retries cannot
    // increase the operator's storage budget. Keep those cases distinct.
    match code {
        Some(ErrorCode::DiskFull) => StatusCode::INSUFFICIENT_STORAGE,
        _ => StatusCode::SERVICE_UNAVAILABLE,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_full_database_rolls_back_earlier_rows_and_accepts_the_same_batch_after_expansion() {
        let mut db = Connection::open_in_memory().unwrap();
        db.execute_batch(
            "CREATE TABLE log(id INTEGER PRIMARY KEY, body BLOB); INSERT INTO log VALUES(1, 0);",
        )
        .unwrap();
        let bytes = limit(&db, 1).unwrap();
        let upload = |db: &mut Connection| -> rusqlite::Result<()> {
            let tx = db.transaction()?;
            tx.execute("INSERT INTO log VALUES(2,1)", [])?;
            tx.execute("INSERT INTO log VALUES(3,zeroblob(65536))", [])?;
            tx.commit()
        };
        assert_eq!(
            storage_error(upload(&mut db).unwrap_err()),
            StatusCode::INSUFFICIENT_STORAGE
        );
        let last = |db: &Connection| {
            db.query_row("SELECT max(id) FROM log", [], |r| r.get::<_, i64>(0))
                .unwrap()
        };
        assert_eq!(last(&db), 1);
        limit(&db, bytes + 131072).unwrap();
        upload(&mut db).unwrap();
        assert_eq!(last(&db), 3);
    }
}
