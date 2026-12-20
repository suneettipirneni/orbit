//! A download cursor and an upload receipt make different promises.
//!
//!   saved on device       64 | 65  confirmed by the relay
//!   restored server       64 | --  receipt missing
//!
//! A dependent write must wait for recovery even if all downloaded rows
//! still match. These tests use media so the bytes need no policy header.
use super::media::{exchange, packet, request};
use http::StatusCode;
use rusqlite::Connection;
use sync_engine::{
    encoding,
    log::Log,
    protocol::{Exchange, Receipt, Window},
};
#[test]
fn a_restored_server_must_honor_both_positions_before_accepting_a_write() {
    let log = Log::media(Connection::open_in_memory().unwrap()).unwrap();
    let mut upload = request();
    upload.packets = (1..=65).map(packet).collect();
    let mut echo = log
        .exchange(upload, Window::Delta, Default::default())
        .unwrap();
    assert!(echo
        .changes
        .iter()
        .all(|row| row.payload == sync_engine::protocol::Payload::Echo));
    encoding::pack(&mut echo).unwrap();
    let first = exchange(&log, request()).unwrap();
    assert_eq!(first.changes.len(), 64);
    let positions = first.checkpoints.unwrap();
    assert_ne!(positions.end, positions.head);
    assert_eq!(positions.head, echo.checkpoints.unwrap().head);

    // Simulate a pre-checkpoint archive. Opening it reconstructs the
    // digest chain from the stored IDs, without help from the old server.
    let archive = Connection::open_in_memory().unwrap();
    archive
        .execute_batch("CREATE TABLE changes(cursor INTEGER PRIMARY KEY,id TEXT UNIQUE,body TEXT)")
        .unwrap();
    for row in first.changes {
        archive
            .execute(
                "INSERT INTO changes VALUES(?1,?2,?3)",
                rusqlite::params![row.cursor, row.id, row.body().unwrap()],
            )
            .unwrap();
    }
    let restored = Log::media(archive).unwrap();
    assert_eq!(
        exchange(&restored, request())
            .unwrap()
            .checkpoints
            .unwrap()
            .head,
        positions.end
    );
    let dependent = || Exchange {
        cursor: 64,
        checkpoint: Some(positions.end.clone()),
        receipt: Some(Receipt {
            cursor: 65,
            checkpoint: positions.head.clone(),
        }),
        packets: vec![packet(66)],
        ..request()
    };
    assert_eq!(
        exchange(&restored, dependent()).err(),
        Some(StatusCode::PRECONDITION_FAILED)
    );
    // A different row at 65 must also fail, even though the lengths match.
    exchange(
        &restored,
        Exchange {
            packets: vec![packet(99)],
            ..request()
        },
    )
    .unwrap();
    assert_eq!(
        exchange(&restored, dependent()).err(),
        Some(StatusCode::PRECONDITION_FAILED)
    );
    assert_eq!(restored.subscribe().borrow().cursor, 65);
    assert_eq!(exchange(&log, dependent()).unwrap().head, 66);
}

#[test]
fn a_corrupt_archive_cannot_claim_a_continuous_history() {
    // A gap at 1 leaves no previous digest from which to derive 2.
    let db = Connection::open_in_memory().unwrap();
    db.execute_batch(
        "CREATE TABLE changes(cursor INTEGER PRIMARY KEY,id TEXT,body TEXT);
         INSERT INTO changes VALUES(2,'a','00');",
    )
    .unwrap();
    assert!(Log::media(db).is_err());
    let db = Connection::open_in_memory().unwrap();
    db.execute_batch("PRAGMA query_only=ON").unwrap();
    assert!(Log::media(db).is_err());
}
