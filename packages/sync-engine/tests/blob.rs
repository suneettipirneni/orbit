use object_store::{memory::InMemory, path::Path, ObjectStoreExt};
use std::{fs, io::ErrorKind, sync::Arc};
use sync_engine::blob::{digest, read_file, BlobStore, LIMIT};

#[test]
fn only_bounded_regular_files_can_be_read() {
    let dir = std::env::temp_dir().join(format!("sync-blobs-{}", std::process::id()));
    fs::create_dir(&dir).unwrap();
    let id = digest(b"sealed");
    assert!(read_file(&dir, "../data").is_err());
    assert!(read_file(&dir, &id).is_err());
    fs::create_dir(dir.join(&id)).unwrap();
    assert!(read_file(&dir, &id).is_err());
    fs::remove_dir(dir.join(&id)).unwrap();
    let file = fs::File::create(dir.join(&id)).unwrap();
    file.set_len(LIMIT as u64 + 1).unwrap();
    assert!(read_file(&dir, &id).is_err());
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn providers_require_an_explicit_bucket_without_embedded_secrets() {
    for url in [
        "",
        "file:///tmp",
        "s3://user@bucket",
        "s3://:key@bucket",
        "gs://bucket?key",
        "az://bucket#key",
        "s3:///",
    ] {
        assert!(BlobStore::cloud(url, Vec::new()).is_err());
    }
    for (url, key, value) in [
        ("s3://bucket/prefix", "AWS_REGION", "us-east-1"),
        ("gs://bucket/prefix", "GOOGLE_SKIP_SIGNATURE", "true"),
        (
            "az://container/prefix",
            "AZURE_STORAGE_ACCOUNT_NAME",
            "example",
        ),
    ] {
        assert!(
            BlobStore::cloud(url, vec![(key.to_owned(), value.to_owned())]).is_ok(),
            "{url}"
        );
    }
}

#[test]
fn put_and_get_share_the_same_digest_and_prefix() {
    tokio::runtime::Builder::new_current_thread()
        .build()
        .unwrap()
        .block_on(async {
            let sdk = Arc::new(InMemory::new());
            let blobs = BlobStore::new(sdk.clone(), Path::from("vault"));
            let bytes = b"sealed".to_vec();
            let id = blobs.put(bytes.clone()).await.unwrap();
            assert_eq!(id, digest(&bytes));
            assert_eq!(blobs.put(bytes.clone()).await.unwrap(), id);
            assert_eq!(blobs.get(&id).await.unwrap(), bytes);
            assert!(blobs.get("../data").await.is_err());
            assert_eq!(
                blobs.get(&digest(b"unknown")).await.unwrap_err().kind(),
                ErrorKind::NotFound
            );
            assert!(blobs.put(vec![0; LIMIT + 1]).await.is_err());

            let path = Path::from("vault").join(id.as_str());
            for invalid in [vec![1; 6], vec![2; LIMIT + 1]] {
                sdk.put(&path, invalid.into()).await.unwrap();
                assert_eq!(
                    blobs.get(&id).await.unwrap_err().kind(),
                    ErrorKind::InvalidData
                );
            }
        });
}
