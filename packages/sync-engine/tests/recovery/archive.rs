// A synthetic app with no study-specific entities. Use real SQLite files
// so the archived prefix must survive dropping every connection.
use super::Database;
use http::StatusCode;
use rusqlite::Connection;
use std::fs;
use sync_engine::{
    log::{Log, CURRENT},
    policy::{Policy, Rule},
    protocol::{Exchange, Packet, Page, Window},
    schema::{integer, table, Schema},
};
const MARKER: &str = "11111111111111111111111111111111";
const RULES: &[Rule] = &[Rule::new(MARKER, 2, Policy::Conditional).named("EDIT")];

fn schema() -> Schema {
    Schema::new(
        [table("things")
            .columns([integer("id"), integer("count")])
            .primary_key(["id"])],
        RULES,
    )
    .unwrap()
}
fn packet(n: u64) -> Packet {
    Packet {
        id: format!("{n:024x}"),
        body: format!("{MARKER}00000000{n:032x}{}", "ab".repeat(110000)),
    }
}
fn send(log: &Log, cursor: i64, packets: Vec<Packet>) -> Result<Page, StatusCode> {
    log.exchange(
        Exchange {
            receipt: None,
            checkpoint: None,
            encoding: None,
            protocol: Some(CURRENT),
            cursor,
            wait: false,
            packets,
        },
        Window::Standard,
        Default::default(),
    )
}
fn checkpoint(db: &Connection, cursor: i64) -> String {
    db.query_row(
        "SELECT lower(hex(digest)) FROM checkpoints WHERE cursor=?1",
        [cursor],
        |r| r.get(0),
    )
    .unwrap()
}
fn fixture(label: &str) -> (Database, Connection, String) {
    let database = Database::new(label);
    let path = database.path();
    let manifest = "a".repeat(64);
    fs::write(database.0.join(&manifest), b"test manifest").unwrap();
    {
        let log = Log::open_schema_with_archive(&path, &schema(), &database.0).unwrap();
        assert_eq!(
            send(&log, 0, (1..=12).map(packet).collect()).unwrap().head,
            12
        );
    }
    let mut db = Connection::open(path).unwrap();
    db.execute_batch("PRAGMA journal_mode=DELETE").unwrap();
    Log::check_archive_inventory(&db, &database.0).unwrap();
    Log::pack_snapshot(&mut db).unwrap();
    (database, db, manifest)
}

#[test]
fn archive_twice_and_cross_the_boundary_in_both_directions() {
    let (database, mut db, id) = fixture("prefix");
    let root = &database.0;
    let before = fs::metadata(database.path()).unwrap().len();
    let first = checkpoint(&db, 10);
    assert!(Log::archive_prefix(&mut db, root, 10, &"0".repeat(64), &id, &[]).is_err());
    assert!(Log::archive_prefix(&mut db, root, 10, &first, &id, &["missing"]).is_err());
    Log::archive_prefix(&mut db, root, 10, &first, &id, &[&id]).unwrap();
    assert!(fs::metadata(database.path()).unwrap().len() < before / 2);
    assert!(Log::archive_prefix(&mut db, root, 10, &first, &id, &[]).is_err());
    Log::attach_archive(&db, root).unwrap();
    Log::pack_snapshot(&mut db).unwrap();
    let next = checkpoint(&db, 11);
    Log::archive_prefix(&mut db, root, 11, &next, &id, &[]).unwrap();
    drop(db);
    let log = Log::open_schema_with_archive(database.path(), &schema(), root).unwrap();
    for n in 1..=12 {
        let page = send(&log, n - 1, vec![]).unwrap();
        assert_eq!(
            page.changes[0].body.as_ref().unwrap(),
            &packet(n as u64).body
        );
    }
    let mut collision = packet(2);
    collision.body = packet(3).body;
    assert_eq!(
        send(&log, 12, vec![packet(13), collision]).err(),
        Some(StatusCode::CONFLICT)
    );
    assert_eq!(send(&log, 12, vec![packet(1)]).unwrap().head, 12);
    assert_eq!(send(&log, 12, vec![packet(13)]).unwrap().head, 13);
}

#[test]
fn malformed_inputs_cannot_discard_hot_bytes() {
    let (database, mut db, id) = fixture("malformed");
    let root = &database.0;
    let first = checkpoint(&db, 10);
    for sql in [
        "UPDATE changes SET payload=x'42' WHERE cursor=1",
        "DELETE FROM changes WHERE cursor=2",
        "UPDATE changes SET payload=zeroblob(8388608) WHERE cursor=1",
    ] {
        let copy = root.join("bad.sqlite");
        fs::copy(database.path(), &copy).unwrap();
        let mut bad = Connection::open(copy).unwrap();
        bad.execute_batch(sql).unwrap();
        assert!(Log::archive_prefix(&mut bad, root, 10, &first, &id, &[]).is_err());
        assert!(!bad.table_exists(None, "archive_index").unwrap());
    }
    Log::archive_prefix(&mut db, root, 10, &first, &id, &[]).unwrap();
    let block: String = db
        .query_row("SELECT block FROM archive_index WHERE cursor=1", [], |r| {
            r.get(0)
        })
        .unwrap();
    let path = root.join(&block);
    fs::remove_file(&path).unwrap();
    assert!(Log::check_archive_inventory(&db, root).is_err());
    Log::attach_archive(&db, root).unwrap();
    // SQLite refuses to replace the archive reader while a statement
    // is stepping. A second attachment must propagate that error.
    {
        let mut stmt = db.prepare("SELECT cursor FROM changes").unwrap();
        let mut rows = stmt.query([]).unwrap();
        assert!(rows.next().unwrap().is_some());
        assert!(Log::attach_archive(&db, root).is_err());
    }
    let read = || {
        db.query_row(
            "SELECT body FROM restored_changes WHERE cursor=1",
            [],
            |r| r.get::<_, String>(0),
        )
    };
    assert!(read().is_err());
    fs::create_dir(&path).unwrap();
    assert!(read().is_err());
    fs::remove_dir(&path).unwrap();
    fs::write(&path, b"wrong").unwrap();
    assert!(read().is_err());
    db.execute(
        "UPDATE archive_index SET block='../wrong' WHERE cursor=1",
        [],
    )
    .unwrap();
    assert!(read().is_err());
    db.execute("DELETE FROM archive_index WHERE cursor=2", [])
        .unwrap();
    assert!(Log::check_archive_inventory(&db, root).is_err());
}

#[test]
fn damaged_indexes_cannot_create_a_usable_archive() {
    let (database, mut db, id) = fixture("bad-index");
    let root = &database.0;
    let first = checkpoint(&db, 10);
    db.execute_batch("CREATE TABLE archive_snapshots(unrelated TEXT)")
        .unwrap();
    assert!(Log::archive_prefix(&mut db, root, 10, &first, &id, &[]).is_err());
    db.execute_batch("DROP TABLE archive_snapshots").unwrap();
    Log::archive_prefix(&mut db, root, 10, &first, &id, &[]).unwrap();
    Log::attach_archive(&db, root).unwrap();
    db.execute_batch("UPDATE archive_index SET start=0 WHERE cursor=1")
        .unwrap();
    assert!(db
        .query_row(
            "SELECT body FROM restored_changes WHERE cursor=1",
            [],
            |r| r.get::<_, String>(0)
        )
        .is_err());
    db.execute_batch("DROP TABLE archive_required").unwrap();
    assert!(Log::check_archive_inventory(&db, root).is_err());
    db.execute_batch("ALTER TABLE archive_index RENAME COLUMN cursor TO other")
        .unwrap();
    assert!(Log::check_archive_inventory(&db, root).is_err());

    db.execute_batch("DELETE FROM archive_snapshots").unwrap();
    assert!(Log::check_archive_inventory(&db, root).is_err());

    // A connection supplied by another library may have private views
    // of its own. Never use its pager instead of the core's wire layout.
    let db = Connection::open(database.path()).unwrap();
    db.execute_batch(
        "ALTER TABLE archive_index RENAME COLUMN other TO cursor;
                       CREATE TEMP VIEW wire_changes AS SELECT 1",
    )
    .unwrap();
    Log::attach_archive(&db, root).unwrap();
    assert!(Log::new(db, RULES).is_err());
}

#[test]
fn expiration_stops_stale_writes_but_preserves_retries_and_future_archives() {
    let (database, mut db, id) = fixture("expiration");
    let root = &database.0;
    let digest = checkpoint(&db, 10);
    Log::archive_prefix(&mut db, root, 10, &digest, &id, &[&id]).unwrap();
    assert!(Log::expire_prefix(&mut db, root, 10, "", &id, &[&id]).is_err());
    Log::expire_prefix(&mut db, root, 10, &digest, &id, &[&id]).unwrap();
    assert_eq!(
        fs::read_dir(root)
            .unwrap()
            .filter(|f| f.as_ref().unwrap().file_name().len() == 64)
            .count(),
        1
    );
    Log::attach_archive(&db, root).unwrap();
    Log::pack_snapshot(&mut db).unwrap();
    let next = checkpoint(&db, 11);
    Log::archive_prefix(&mut db, root, 11, &next, &id, &[]).unwrap();
    drop(db);
    let log = Log::open_schema_with_archive(database.path(), &schema(), root).unwrap();
    assert_eq!(
        send(&log, 9, vec![packet(13)]).err(),
        Some(StatusCode::PRECONDITION_FAILED)
    );
    let page = send(&log, 10, vec![packet(1)]).unwrap();
    assert_eq!(page.head, 12);
    assert_eq!(page.changes[0].body.as_ref().unwrap(), &packet(11).body);
    let collision = Packet {
        id: packet(1).id,
        body: packet(2).body,
    };
    assert_eq!(
        send(&log, 12, vec![packet(13), collision]).err(),
        Some(StatusCode::CONFLICT)
    );
    assert_eq!(send(&log, 12, vec![]).unwrap().head, 12);
    drop(log);
    let mut db = Connection::open(database.path()).unwrap();
    Log::attach_archive(&db, root).unwrap();
    let digest = checkpoint(&db, 12);
    Log::expire_prefix(&mut db, root, 12, &digest, &id, &[]).unwrap();
    Log::pack_snapshot(&mut db).unwrap();
    db.execute("DELETE FROM expired_packets WHERE cursor=2", [])
        .unwrap();
    assert!(Log::check_archive_inventory(&db, root).is_err());
}

#[test]
fn corrupt_range_never_removes_archive_files() {
    let (database, mut db, id) = fixture("damaged-expiration");
    let root = &database.0;
    let digest = checkpoint(&db, 10);
    Log::archive_prefix(&mut db, root, 10, &digest, &id, &[]).unwrap();
    db.execute("UPDATE archive_index SET start=0 WHERE cursor=1", [])
        .unwrap();
    let block: String = db
        .query_row("SELECT block FROM archive_index WHERE cursor=1", [], |r| {
            r.get(0)
        })
        .unwrap();
    assert!(Log::expire_prefix(&mut db, root, 10, &digest, &id, &[]).is_err());
    assert!(root.join(block).exists());
    assert!(!db.table_exists(None, "expired_packets").unwrap());
}
