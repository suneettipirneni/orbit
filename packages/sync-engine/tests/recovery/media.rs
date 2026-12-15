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
            body: page.changes[0].body.take().unwrap(),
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
    assert_eq!(original.changes[0].body.as_ref(), Some(&packet(1).body));
}
