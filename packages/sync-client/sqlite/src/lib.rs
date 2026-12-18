//! Observe one SQLite connection, independently of how writes arrive.
//!
//!   SQL write -> TEMP marker -> commit   -> take_batch() -> client
//!                            -> rollback -> marker disappears too
//!
//! Install once on each writer after opening its schema. The owner calls
//! take_batch before releasing its serialized turn. The marker table and
//! triggers are private to that connection and disappear when it closes.

mod rows;
pub use rows::{observe_rows, take_batch};

use rusqlite::{Connection, Result};

fn identifier(name: &str) -> bool {
    !name.is_empty() && name.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_')
}

/// Pass physical tables or view names from a trusted schema. Views that
/// have no storage of their own are skipped. Only names are published.
pub fn observe_tables<'a>(
    db: &Connection,
    tables: impl IntoIterator<Item = &'a str>,
) -> Result<()> {
    db.execute_batch(
        "CREATE TEMP TABLE IF NOT EXISTS sync_view_changes(name TEXT PRIMARY KEY) WITHOUT ROWID",
    )?;
    for name in tables {
        // SQL parameters cannot represent identifiers. Restrict the
        // generated names and quote them even when they are SQL keywords.
        if !identifier(name) {
            return Err(rusqlite::Error::InvalidQuery);
        }
        if !db
            .prepare_cached("SELECT 1 FROM main.sqlite_schema WHERE type='table' AND name=?")?
            .exists([name])?
        {
            continue;
        }
        for event in ["INSERT", "UPDATE", "DELETE"] {
            // One marker per table, even for a large import. WHEN also
            // prevents a caller's ON CONFLICT policy overriding INSERT OR IGNORE.
            db.execute_batch(&format!(
                "CREATE TEMP TRIGGER IF NOT EXISTS sync_view_{name}_{event}
                 AFTER {event} ON main.[{name}]
                 WHEN NOT EXISTS(SELECT 1 FROM sync_view_changes WHERE name='{name}')
                 BEGIN INSERT INTO sync_view_changes VALUES('{name}'); END;"
            ))?;
        }
    }
    Ok(())
}

/// Compatibility path for hosts that only consume names. Always drain
/// the rows too, so switching consumers cannot replay old changes.
pub fn take_changes(db: &Connection) -> Result<Vec<String>> {
    let (names, _) = rows::drain(db)?;
    Ok(names)
}

fn take_names(db: &Connection) -> Result<Vec<String>> {
    // A multi-call transaction can still roll back.
    if !db.is_autocommit() {
        return Ok(Vec::new());
    }
    let mut query = db.prepare_cached("SELECT name FROM sync_view_changes ORDER BY name")?;
    let changed = query
        .query_map([], |row| row.get::<_, String>(0))?
        .collect::<Result<Vec<_>>>()?;
    if !changed.is_empty() {
        db.prepare_cached("DELETE FROM sync_view_changes")?
            .execute([])?;
    }
    Ok(changed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn publishes_one_name_per_committed_table_only() -> Result<()> {
        let db = Connection::open_in_memory()?;
        db.execute_batch(
            "CREATE TABLE jobs(id INTEGER PRIMARY KEY, done INTEGER);
                          CREATE TABLE [order](id TEXT PRIMARY KEY) WITHOUT ROWID;
                          CREATE TABLE private(id INTEGER);",
        )?;
        observe_tables(&db, ["jobs", "order", "missing"])?;
        observe_tables(&db, ["jobs"])?;
        assert!(observe_tables(&db, ["jobs; DROP TABLE jobs"]).is_err());
        db.execute_batch("BEGIN; INSERT INTO jobs VALUES(1,0),(2,0);")?;
        assert!(take_changes(&db)?.is_empty());
        db.execute_batch("ROLLBACK; INSERT INTO private VALUES(1);")?;
        assert!(take_changes(&db)?.is_empty());
        db.execute_batch(
            "BEGIN; INSERT INTO jobs VALUES(1,0),(2,0);
                          INSERT INTO [order] VALUES('a'); COMMIT;",
        )?;
        assert_eq!(take_changes(&db)?, ["jobs", "order"]);
        db.execute_batch("UPDATE jobs SET done=1; DELETE FROM jobs;")?;
        assert_eq!(take_changes(&db)?, ["jobs"]);
        assert!(take_changes(&db)?.is_empty());
        Ok(())
    }
}
