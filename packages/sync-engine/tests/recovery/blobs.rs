use super::media::{exchange, packet, request};
use http::StatusCode;
use rusqlite::Connection;
use sync_engine::{
    log::Log,
    protocol::{Exchange, Packet, Window},
};
#[tokio::test]
async fn packed_media_moves_bytes_without_changing_receipts_or_retries() {
    use object_store::{memory::InMemory, path::Path};
    use sync_engine::blob::{BlobSource, BlobStore};
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("media.sqlite");
    let log = Log::open_media(&path).unwrap();
    // This host keeps 48 KiB inline and offloads at exactly 64 KiB.
    // Both still fit together in the first ordered page.
    let body = "ab".repeat(64 * 1024);
    let upload = || Exchange {
        packets: vec![
            Packet {
                body: body.clone(),
                ..packet(1)
            },
            Packet {
                body: "ef".repeat(48 * 1024),
                ..packet(2)
            },
        ],
        ..request()
    };
    exchange(&log, upload()).unwrap();
    let label = "a".repeat(32);
    let mut headers = http::HeaderMap::new();
    headers.insert(
        "orbit-media-index",
        format!("{label}{}1", "c".repeat(24)).parse().unwrap(),
    );
    let third = Packet {
        body: "cd".repeat(96 * 1024),
        ..packet(3)
    };
    let head = log
        .exchange(
            Exchange {
                packets: vec![third],
                ..request()
            },
            Window::Standard,
            sync_engine::media::Hints::parse(&headers, 1).unwrap(),
        )
        .unwrap()
        .checkpoints
        .unwrap()
        .head;
    headers.clear();
    headers.insert("orbit-media-want", label.parse().unwrap());
    drop(log);
    let mut copy = Connection::open(&path).unwrap();
    let store = BlobStore::new(std::sync::Arc::new(InMemory::new()), Path::from("blobs"));
    let history = sync_engine::blob::BlobHistory {
        database: "media.sqlite",
        offload_from_bytes: 64 * 1024,
        preview_bytes: 96 * 1024,
        preview_budget: std::time::Duration::from_secs(1),
    };
    let budget = history.preview_budget;
    assert!(Log::offload_media(&mut copy, &store, &history)
        .await
        .is_err());
    Log::pack_snapshot(&mut copy).unwrap();
    Log::offload_media(&mut copy, &store, &history)
        .await
        .unwrap();
    assert!(Log::has_external_media(&copy).unwrap());
    assert_eq!(
        copy.query_row("SELECT sum(length(payload)) FROM changes", [], |r| r
            .get::<_, usize>(0))
            .unwrap(),
        48 * 1024
    );
    drop(copy);
    let log = history.open(dir.path()).unwrap();
    assert_eq!(
        exchange(&log, request()).err(),
        Some(StatusCode::SERVICE_UNAVAILABLE)
    );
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
    let pending = log
        .prepare_exchange(upload(), Window::Standard, Default::default())
        .unwrap();
    let cloud = BlobSource::Cloud(store.clone());
    let page = cloud.resolve(&history, pending, budget).await.unwrap();
    // A host that loses its bucket configuration must never acknowledge
    // an empty placeholder as though it were a complete attachment.
    let pending = log
        .prepare_exchange(request(), Window::Standard, Default::default())
        .unwrap();
    let local = BlobSource::Local(dir.path().to_owned());
    assert_eq!(
        local.resolve(&history, pending, budget).await.err(),
        Some(StatusCode::SERVICE_UNAVAILABLE)
    );
    assert_eq!(page.head, 3);
    assert_eq!(page.checkpoints.unwrap().head, head);
    assert_eq!(page.changes[0].body.as_ref().unwrap(), &body);
    let empty = BlobStore::new(std::sync::Arc::new(InMemory::new()), Path::from("missing"));
    let pending = log
        .prepare_exchange(request(), Window::Standard, Default::default())
        .unwrap();
    assert_eq!(
        pending.resolve(&empty, budget).await.err(),
        Some(StatusCode::BAD_GATEWAY)
    );
    // The third packet falls outside this page. Its preview may
    // fail without withholding the two ordered packets.
    let preview = || {
        log.prepare_exchange(
            request(),
            Window::Standard,
            sync_engine::media::Hints::parse(&headers, 0).unwrap(),
        )
        .unwrap()
    };
    assert_eq!(
        preview().resolve(&store, budget).await.unwrap().preview[0].cursor,
        3
    );
    // A smaller host budget omits this same object without withholding
    // earlier changes or advancing the cursor past the missing preview.
    let smaller = sync_engine::blob::BlobHistory {
        preview_bytes: history.preview_bytes - 1,
        ..history
    };
    let limited = smaller.open(dir.path()).unwrap();
    let pending = limited
        .prepare_exchange(
            request(),
            Window::Standard,
            sync_engine::media::Hints::parse(&headers, 0).unwrap(),
        )
        .unwrap();
    let limited_page = cloud.resolve(&smaller, pending, budget).await.unwrap();
    assert!(limited_page.preview.is_empty());
    assert_eq!(limited_page.changes.len(), 2);
    drop(limited);
    let partial = BlobStore::new(std::sync::Arc::new(InMemory::new()), Path::from("partial"));
    partial.put(hex::decode(&body).unwrap()).await.unwrap();
    let page = preview().resolve(&partial, budget).await.unwrap();
    assert_eq!(page.changes.len(), 2);
    assert!(page.preview.is_empty());
    drop(log);
    let mut copy = Connection::open(&path).unwrap();
    copy.execute("UPDATE media_blobs SET size=size+1", [])
        .unwrap();
    assert!(Log::hydrate_media(&mut copy, &store).await.is_err());
    copy.execute("UPDATE media_blobs SET size=size-1", [])
        .unwrap();
    copy.execute_batch("CREATE TEMP TABLE saved AS SELECT * FROM media_blobs; DELETE FROM media_blobs WHERE cursor=1").unwrap();
    assert!(Log::hydrate_media(&mut copy, &store).await.is_err());
    copy.execute_batch("INSERT OR IGNORE INTO media_blobs SELECT * FROM saved")
        .unwrap();
    Log::hydrate_media(&mut copy, &store).await.unwrap();
    assert!(!Log::has_external_media(&copy).unwrap());
    let log = Log::media(copy).unwrap();
    assert_eq!(exchange(&log, upload()).unwrap().head, 3);
}
