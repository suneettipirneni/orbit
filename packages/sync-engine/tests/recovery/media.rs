//! Media packets share the ordered log but have no collection policy header.
use http::StatusCode;
use rusqlite::Connection;
use sync_engine::{
    encoding,
    log::Log,
    protocol::{Exchange, Packet, Page, Receipt, Window},
};

pub(super) fn request() -> Exchange {
    Exchange {
        receipt: None,
        checkpoint: Some("0".repeat(64)),
        encoding: None,
        protocol: None,
        cursor: 0,
        packets: vec![],
        wait: false,
    }
}

pub(super) fn packet(id: usize) -> Packet {
    Packet {
        id: format!("{id:024x}"),
        body: "00".repeat(16),
    }
}

pub(super) fn exchange(log: &Log, request: Exchange) -> Result<Page, StatusCode> {
    log.exchange(request, Window::Standard, Default::default())
}

#[test]
fn media_encoding_round_trips_and_invalid_requests_do_not_append() {
    let log = Log::media(Connection::open_in_memory().unwrap()).unwrap();
    assert!(log.limit(1 << 20).unwrap() > 0);
    log.usage().unwrap();
    log.usage_with_checkpoint().unwrap();
    let mut upload = Exchange {
        packets: vec![packet(1)],
        ..request()
    };
    encoding::unpack(&mut upload, 32).unwrap();
    let mut page = exchange(&log, upload).unwrap();
    encoding::pack(&mut page).unwrap();
    let mut retry = Exchange {
        encoding: page.encoding,
        packets: vec![Packet {
            id: packet(1).id,
            body: page.changes[0].body().unwrap().to_owned(),
        }],
        ..request()
    };
    encoding::unpack(&mut retry, 32).unwrap();
    assert_eq!(retry.packets[0].body, packet(1).body);
    assert_eq!(exchange(&log, retry).unwrap().head, 1);

    for (invalid, status) in [
        (
            Exchange {
                cursor: 2,
                checkpoint: None,
                ..request()
            },
            StatusCode::CONFLICT,
        ),
        (
            Exchange {
                protocol: Some(6),
                ..request()
            },
            StatusCode::UPGRADE_REQUIRED,
        ),
        (
            Exchange {
                receipt: Some(Receipt {
                    cursor: 0,
                    checkpoint: "0".repeat(64),
                }),
                ..request()
            },
            StatusCode::BAD_REQUEST,
        ),
    ] {
        assert_eq!(exchange(&log, invalid).err(), Some(status));
    }
    assert_eq!(log.subscribe().borrow().cursor, 1);
}

#[test]
fn failed_routing_writes_never_leave_orphaned_packets() {
    use sync_engine::media::Hints;
    let database = super::Database::new("routing");
    let path = database.path();
    let log = Log::open_media(&path).unwrap();
    let db = Connection::open(&path).unwrap();
    let mut headers = http::HeaderMap::new();
    headers.insert("orbit-media-index", "0".repeat(57).parse().unwrap());
    for (table, hints) in [
        ("media_boundary", Hints::default()),
        ("media_parts", Hints::parse(&headers, 1).unwrap()),
    ] {
        db.execute_batch(&format!(
            "CREATE TRIGGER block BEFORE INSERT ON {table}
            BEGIN SELECT RAISE(ABORT,'simulated write failure'); END;"
        ))
        .unwrap();
        let write = Exchange {
            packets: vec![packet(1)],
            ..request()
        };
        assert_eq!(
            log.exchange(write, Window::Standard, hints).err(),
            Some(StatusCode::SERVICE_UNAVAILABLE)
        );
        assert_eq!(Log::backup_position(&db).unwrap(), 0);
        db.execute_batch("DROP TRIGGER block").unwrap();
    }
    // A damaged body cannot produce a successful empty page. Once the
    // storage problem is fixed, the device can retry at the same cursor.
    exchange(
        &log,
        Exchange {
            packets: vec![packet(1)],
            ..request()
        },
    )
    .unwrap();
    db.execute("UPDATE changes SET body=CAST(x'ff' AS TEXT)", [])
        .unwrap();
    assert_eq!(
        exchange(&log, request()).err(),
        Some(StatusCode::SERVICE_UNAVAILABLE)
    );
    db.execute("UPDATE changes SET body=?1", [packet(1).body])
        .unwrap();
    assert_eq!(exchange(&log, request()).unwrap().head, 1);
}

#[test]
fn large_media_retries_after_expansion_and_downloads_one_page_at_a_time() {
    let log = Log::media(Connection::open_in_memory().unwrap()).unwrap();
    let upload = || Exchange {
        packets: vec![
            packet(1),
            Packet {
                body: "aa".repeat(128 * 1024),
                ..packet(2)
            },
        ],
        ..request()
    };
    log.limit(1).unwrap();
    assert_eq!(
        exchange(&log, upload()).err(),
        Some(StatusCode::INSUFFICIENT_STORAGE)
    );
    assert_eq!(log.subscribe().borrow().cursor, 0);
    log.limit(1024 * 1024).unwrap();
    let first = exchange(&log, upload()).unwrap();
    assert_eq!(first.head, 2);
    assert_eq!(first.changes.len(), 1);
    let next = exchange(
        &log,
        Exchange {
            cursor: 1,
            checkpoint: Some(first.checkpoints.unwrap().end),
            ..request()
        },
    )
    .unwrap();
    assert_eq!(next.changes[0].cursor, 2);
}

#[test]
fn an_id_cannot_be_reused_with_different_bytes() {
    let log = Log::media(Connection::open_in_memory().unwrap()).unwrap();
    exchange(
        &log,
        Exchange {
            packets: vec![packet(1)],
            ..request()
        },
    )
    .unwrap();
    let mut altered = packet(1);
    altered.body = "ff".repeat(16);
    let retry = Exchange {
        packets: vec![packet(2), altered],
        ..request()
    };
    assert_eq!(exchange(&log, retry).err(), Some(StatusCode::CONFLICT));
    let original = exchange(&log, request()).unwrap();
    assert_eq!(original.head, 1);
    assert_eq!(original.changes[0].body(), Some(packet(1).body.as_str()));
}

#[test]
fn packed_snapshot_preserves_binary_bodies_and_rejects_broken_history() {
    let db = super::Database::new("packed-media");
    let path = db.path();
    let log = Log::open_media(&path).unwrap();
    let upload = || Exchange {
        packets: vec![
            // A media body that resembles a fragmented collection operation.
            Packet {
                id: packet(1).id,
                body: "4f726269742f70617274732f7631000100ff".into(),
            },
            packet(2),
        ],
        ..request()
    };
    let first = exchange(&log, upload()).unwrap();
    drop(log);
    let mut copy = Connection::open(&path).unwrap();
    for damage in [
        "UPDATE checkpoints SET digest=zeroblob(32) WHERE cursor=1",
        "UPDATE checkpoints SET digest=randomblob(32) WHERE cursor=0",
        "UPDATE changes SET body=upper(body) WHERE cursor=1",
        "DELETE FROM changes WHERE cursor=1",
        "DELETE FROM checkpoints WHERE cursor=0",
        "DROP TABLE decisions",
    ] {
        // Damage a disposable clone. The conversion must fail before it
        // publishes a new table, even if the tail positions still agree.
        let broken = db.0.join("broken.sqlite");
        copy.execute("VACUUM INTO ?1", [broken.to_str().unwrap()])
            .unwrap();
        let mut other = Connection::open(&broken).unwrap();
        other.execute_batch(damage).unwrap();
        assert!(Log::pack_snapshot(&mut other).is_err());
        assert!(!other.table_exists(None, "packed_changes").unwrap());
        drop(other);
        std::fs::remove_file(broken).unwrap();
    }
    assert_eq!(Log::pack_snapshot(&mut copy).unwrap(), 2);
    let log = Log::media(copy).unwrap();
    let retry = exchange(&log, upload()).unwrap();
    assert_eq!(retry.head, 2);
    assert_eq!(
        first.checkpoints.unwrap().head,
        retry.checkpoints.unwrap().head
    );
    assert_eq!(first.changes[0].payload, retry.changes[0].payload);
    assert_eq!(
        exchange(
            &log,
            Exchange {
                packets: vec![packet(1)],
                ..request()
            }
        )
        .err(),
        Some(StatusCode::CONFLICT)
    );
}

#[test]
fn a_connection_cannot_substitute_an_unrelated_wire_view() {
    for packed in [false, true] {
        let db = super::Database::new(if packed {
            "packed-shadow"
        } else {
            "plain-shadow"
        });
        let path = db.path();
        drop(Log::open_media(&path).unwrap());
        let mut copy = Connection::open(path).unwrap();
        if packed {
            assert_eq!(Log::pack_snapshot(&mut copy).unwrap(), 0);
        }
        // A connection supplied by a host can already have temporary
        // objects. Reusing this view would silently page unrelated rows.
        copy.execute_batch("CREATE TEMP VIEW wire_changes AS SELECT 1 AS cursor")
            .unwrap();
        assert!(Log::media(copy).is_err());
    }
}
