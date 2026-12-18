//! Drive the public log as two independent writers. Only the server can
//! see the other writer's commit between the start and end of an upload.
//!
//!    uploader      relay (restarts)       peer
//!    part 0  --->  staged
//!                  accepted       <----  edit
//!    part 1  --->  conflict
//!
//! A retry after losing the reply must see those same three positions.

use http::StatusCode;
use rusqlite::Connection;
use sync_engine::{
    log::{Log, CURRENT},
    policy::{Policy, Rule},
    protocol::{Exchange, Packet, Page, Window},
};

const MARKER: &str = "11111111111111111111111111111111";
const RULES: &[Rule] = &[Rule::new(MARKER, 2, Policy::Conditional)];
const MAGIC: &str = "4f726269742f70617274732f76310001";
const SIZE: usize = 240 * 1024;
const OP: &str = "aaaaaaaaaaaaaaaaaaaaaaaa";

fn edit(id: &str) -> Packet {
    // Both writers claim the initial version of resource 1.
    Packet {
        id: id.into(),
        body: format!("{MARKER}00000001{:032x}{:024x}{:032x}", 1, 0, 0),
    }
}

fn part(index: usize, tag: char) -> Packet {
    // The relay can check the wire ID against the public tag prefix.
    // Only the receiving clients have keys to verify a real tag.
    let tag = tag.to_string().repeat(64);
    let mut operation = edit(OP).body;
    operation.push_str(&"0".repeat(SIZE));
    let total = operation.len();
    let data = &operation[index * SIZE..total.min((index + 1) * SIZE)];
    Packet {
        id: tag[..24].into(),
        body: format!("{MAGIC}{OP}{index:08x}{total:08x}{data}{tag}"),
    }
}

fn send(log: &Log, packets: Vec<Packet>) -> Result<Page, StatusCode> {
    log.exchange(
        Exchange {
            receipt: None,
            checkpoint: None,
            encoding: None,
            protocol: Some(CURRENT),
            cursor: 0,
            packets,
            wait: false,
        },
        Window::Standard,
        Default::default(),
    )
}

#[test]
fn resume_after_restart_compares_against_the_latest_committed_edit() {
    let database = super::Database::new("transfer");
    let path = database.path();
    {
        let log = Log::open_collection(&path, RULES).unwrap();
        let page = send(&log, vec![part(0, 'b')]).unwrap();
        assert_eq!(page.changes[0].verdict.as_deref(), Some("staged"));
    }
    let log = Log::open_collection(&path, RULES).unwrap();
    let head = log.subscribe();
    assert!(!head.borrow().accepts(Some(CURRENT - 1)));
    assert_eq!(
        send(&log, vec![edit("dddddddddddddddddddddddd")])
            .unwrap()
            .head,
        2
    );
    for _ in 0..2 {
        let page = send(&log, vec![part(1, 'c')]).unwrap();
        assert_eq!(page.head, 3);
        assert_eq!(
            page.changes
                .iter()
                .map(|row| row.verdict.as_deref().unwrap())
                .collect::<Vec<_>>(),
            ["staged", "accepted", "conflict"]
        );
    }
}

#[test]
fn failed_batch_releases_the_reservation_and_does_not_wake_readers() {
    let log = Log::new(Connection::open_in_memory().unwrap(), RULES).unwrap();
    let head = log.subscribe();
    for invalid in [
        vec![part(1, 'c')],
        vec![part(0, 'b'), edit(OP)],
        vec![part(0, 'b'), part(0, 'd')],
    ] {
        assert_eq!(send(&log, invalid).err(), Some(StatusCode::CONFLICT));
        assert!(!head.has_changed().unwrap());
    }
    let page = send(&log, vec![part(0, 'b'), part(1, 'c')]).unwrap();
    assert_eq!(page.changes[1].verdict.as_deref(), Some("accepted"));
    assert_eq!(head.borrow().cursor, 2);
}

#[test]
fn malformed_parts_are_rejected_and_a_whole_edit_is_never_duplicated() {
    let log = Log::new(Connection::open_in_memory().unwrap(), RULES).unwrap();
    let mut short = part(0, 'b');
    short.body.truncate(MAGIC.len());
    for invalid in [short, part(0, 'a'), edit("000000000000000000000000")] {
        assert_eq!(
            send(&log, vec![invalid]).err(),
            Some(StatusCode::BAD_REQUEST)
        );
    }
    send(&log, vec![edit(OP)]).unwrap();
    assert_eq!(send(&log, vec![part(0, 'b')]).unwrap().head, 1);
}

#[test]
fn a_damaged_staging_area_cannot_publish_a_partial_decision() {
    let database = super::Database::new("damaged");
    let path = database.path();
    let log = Log::open_collection(&path, RULES).unwrap();
    send(&log, vec![part(0, 'b')]).unwrap();
    // Model an incomplete restore. The final packet must never be
    // acknowledged as committed with only a subset of its claims.
    let db = Connection::open(&path).unwrap();
    db.execute("UPDATE staged_headers SET data='00'", [])
        .unwrap();
    assert_eq!(
        send(&log, vec![part(1, 'c')]).err(),
        Some(StatusCode::CONFLICT)
    );
    assert_eq!(log.subscribe().borrow().cursor, 1);
}

#[test]
fn failing_to_persist_the_protocol_floor_rolls_back_the_edit() {
    let database = super::Database::new("floor");
    let path = database.path();
    let log = Log::open_collection(&path, RULES).unwrap();
    let db = Connection::open(&path).unwrap();
    db.execute_batch(
        "CREATE TRIGGER block BEFORE UPDATE ON collection_format
        BEGIN SELECT RAISE(ABORT,'simulated write failure'); END;",
    )
    .unwrap();
    assert_eq!(
        send(&log, vec![edit(OP)]).err(),
        Some(StatusCode::SERVICE_UNAVAILABLE)
    );
    assert_eq!(Log::backup_position(&db).unwrap(), 0);
    db.execute_batch("DROP TRIGGER block").unwrap();
    assert_eq!(send(&log, vec![edit(OP)]).unwrap().head, 1);
}

#[test]
fn packing_between_fragments_keeps_reservations_and_completed_retry_receipts() {
    let db = super::Database::new("packed-transfer");
    let path = db.path();
    let log = Log::open_collection(&path, RULES).unwrap();
    send(&log, vec![part(0, 'b')]).unwrap();
    drop(log);
    let original = std::fs::metadata(&path).unwrap().len();
    let pack = || Log::pack_snapshot(&mut Connection::open(&path).unwrap()).unwrap();
    assert_eq!(pack(), 1);
    let size = std::fs::metadata(&path).unwrap().len();
    println!("One staged fragment: {original} -> {size} bytes");
    assert!(size < original);
    let log = Log::open_collection(&path, RULES).unwrap();
    let page = send(&log, vec![part(0, 'b'), part(1, 'c')]).unwrap();
    assert_eq!(page.head, 2);
    assert_eq!(page.changes[1].verdict.as_deref(), Some("accepted"));
    assert_eq!(
        page.changes[0].body.as_deref(),
        Some(part(0, 'b').body.as_str())
    );
    drop(log);
    // Repack a later backup. The final part contributes two IDs.
    assert_eq!(pack(), 2);
    let log = Log::open_collection(&path, RULES).unwrap();
    let retry = send(&log, vec![part(1, 'c'), edit("dddddddddddddddddddddddd")]).unwrap();
    assert_eq!(retry.head, 3);
    assert_eq!(retry.changes[2].verdict.as_deref(), Some("conflict"));
}

#[test]
fn expired_fragments_keep_the_logical_id_for_later_backup_verification() {
    let database = super::Database::new("expired-transfer");
    let path = database.path();
    let log = Log::open_collection(&path, RULES).unwrap();
    send(&log, vec![part(0, 'b'), part(1, 'c')]).unwrap();
    drop(log);
    let mut db = Connection::open(&path).unwrap();
    Log::pack_snapshot(&mut db).unwrap();
    let digest: String = db
        .query_row(
            "SELECT lower(hex(digest)) FROM checkpoints WHERE cursor=2",
            [],
            |r| r.get(0),
        )
        .unwrap();
    let id = "b".repeat(64);
    std::fs::write(database.0.join(&id), b"manifest").unwrap();
    Log::expire_prefix(&mut db, &database.0, 2, &digest, &id, &[]).unwrap();
    Log::attach_archive(&db, &database.0).unwrap();
    assert_eq!(Log::pack_snapshot(&mut db).unwrap(), 2);
}
