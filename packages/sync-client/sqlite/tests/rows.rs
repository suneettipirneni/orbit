use rusqlite::{Connection, Result};
use serde_json::json;
use sync_sqlite::{observe_rows, take_batch};

#[test]
fn transaction_order_rollback_and_projection() -> Result<()> {
    let db = Connection::open_in_memory()?;
    db.execute_batch("CREATE TABLE jobs(id INTEGER PRIMARY KEY, title TEXT, secret BLOB)")?;
    assert!(observe_rows(&db, "jobs", &["id;"]).is_err());
    observe_rows(&db, "jobs", &["id", "title"])?;
    db.execute_batch("BEGIN; INSERT INTO jobs VALUES(1,'a',x'ff'); SAVEPOINT edit; DELETE FROM jobs; ROLLBACK TO edit;")?;
    assert_eq!(take_batch(&db)?, json!({"tables":[],"rows":{}}));
    db.execute_batch("UPDATE jobs SET title='b'; DELETE FROM jobs; COMMIT")?;
    let a = json!({"id":1,"title":"a"});
    let b = json!({"id":1,"title":"b"});
    assert_eq!(
        take_batch(&db)?,
        json!({"tables":["jobs"],"rows":{"jobs":[{"after":a},{"before":a,"after":b},{"before":b}]}})
    );
    db.execute_batch("BEGIN; INSERT INTO jobs(id) VALUES(2); ROLLBACK")?;
    assert_eq!(take_batch(&db)?, json!({"tables":[],"rows":{}}));
    Ok(())
}

#[test]
fn never_publish_partial_or_lossy_batches() -> Result<()> {
    let db = Connection::open_in_memory()?;
    db.execute_batch("CREATE TABLE jobs(id INTEGER PRIMARY KEY, value)")?;
    observe_rows(&db, "jobs", &["id", "value"])?;
    for sql in [
        "WITH RECURSIVE ids(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM ids WHERE x<10000) INSERT INTO jobs(id) SELECT x FROM ids",
        "UPDATE jobs SET value=9007199254740992 WHERE id=1",
        "UPDATE jobs SET value=zeroblob(600) WHERE id=1",
        "DELETE FROM jobs WHERE id=1",
    ] {
        db.execute_batch(sql)?;
        assert_eq!(take_batch(&db)?,json!({"tables":["jobs"],"rows":{}}));
    }
    db.execute_batch("DELETE FROM jobs WHERE id=2")?;
    assert_eq!(take_batch(&db)?["rows"]["jobs"][0]["before"]["id"], 2);
    Ok(())
}
