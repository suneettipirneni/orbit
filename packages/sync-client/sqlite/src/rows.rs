//! Optional projections for ordered local feeds. Each trigger writes into
//! the SAME transaction as the edit. SQLite rolls back both on a failed save.
//!
//!    UPDATE A -> B -> C     drain -> [{before:A,after:B},{before:B,after:C}]
//!    import 10,000 rows     drain -> table name only (never a partial patch)
//!
//! Keep the table marker even with a complete patch. Aggregate queries and
//! consumers that need different columns still need to reread that table.

use super::{identifier, observe_tables, take_names};
use rusqlite::{Connection, Error, Result};
use serde_json::{json, Value};

const LIMIT: usize = 128;

// A JS number cannot round-trip every SQLite integer. Large strings, binary
// payloads and unsupported values also request a snapshot instead of letting
// JSON encoding fail the user's write. NULL here means an invalid image,
// distinct from a nullable field inside an otherwise valid row.
fn image(side: &str, fields: &[&str]) -> String {
    let mut checks = Vec::new();
    let mut pairs = Vec::new();
    for field in fields {
        let v = format!("{side}.[{field}]");
        checks.push(format!(
            "CASE typeof({v})
          WHEN 'integer' THEN {v} BETWEEN -9007199254740991 AND 9007199254740991
          WHEN 'text' THEN length(CAST({v} AS BLOB)) <= 512
          WHEN 'null' THEN 1 ELSE 0 END"
        ));
        pairs.push(format!("'{field}',{v}"));
    }
    format!(
        "CASE WHEN {} THEN json_object({}) END",
        checks.join(" AND "),
        pairs.join(",")
    )
}

/// Install once per table and connection from a trusted schema. Include the
/// primary key and every field used by the local query. Use ordinary DML or
/// UPSERT: SQLite can hide implicit deletes from REPLACE with recursive
/// triggers disabled. Use table-only observation for such writers.
pub fn observe_rows(db: &Connection, table: &str, fields: &[&str]) -> Result<()> {
    if fields.is_empty() || fields.len() > 32 || !fields.iter().all(|f| identifier(f)) {
        return Err(Error::InvalidQuery);
    }
    observe_tables(db, [table])?;
    db.execute_batch("CREATE TEMP TABLE IF NOT EXISTS sync_view_rows(name TEXT, delta TEXT)")?;
    let old = image("OLD", fields);
    let new = image("NEW", fields);
    for (event, delta) in [
        ("INSERT", format!("json_object('after',{new})")),
        (
            "UPDATE",
            format!("json_object('before',{old},'after',{new})"),
        ),
        ("DELETE", format!("json_object('before',{old})")),
    ] {
        // Keep one extra entry as an overflow sentinel. COUNT(*) on this
        // small, unfiltered temporary table does not scan the source table.
        db.execute_batch(&format!(
            "CREATE TEMP TRIGGER IF NOT EXISTS sync_rows_{table}_{event}
             AFTER {event} ON main.[{table}]
             WHEN (SELECT count(*) FROM sync_view_rows) <= {LIMIT}
             BEGIN INSERT INTO sync_view_rows VALUES('{table}', {delta}); END;"
        ))?;
    }
    Ok(())
}

/// A missing rows entry means 'read locally', never 'nothing changed'.
pub fn take_batch(db: &Connection) -> Result<Value> {
    let (tables, rows) = drain(db)?;
    Ok(json!({"tables": tables, "rows": rows}))
}

pub(super) fn drain(db: &Connection) -> Result<(Vec<String>, Value)> {
    let tables = take_names(db)?;
    let mut rows = json!({});
    if !tables.is_empty()
        && db
            .prepare_cached("SELECT 1 FROM temp.sqlite_schema WHERE name='sync_view_rows'")?
            .exists([])?
    {
        let mut query =
            db.prepare_cached("SELECT name,delta FROM sync_view_rows ORDER BY rowid")?;
        let mut cursor = query.query([])?;
        let mut count = 0;
        while let Some(row) = cursor.next()? {
            count += 1;
            let bytes = row.get_ref(1)?.as_bytes()?;
            let parsed = serde_json::from_slice::<Value>(bytes);
            if count > LIMIT
                || !matches!(&parsed, Ok(Value::Object(delta)) if !delta.values().any(Value::is_null))
            {
                rows = json!({});
                break;
            }
            let name: String = row.get(0)?;
            if rows[&name].is_null() {
                rows[&name] = json!([]);
            }
            rows[&name].as_array_mut().unwrap().push(parsed.unwrap());
        }
        drop(cursor);
        db.prepare_cached("DELETE FROM sync_view_rows")?
            .execute([])?;
    }
    Ok((tables, rows))
}
