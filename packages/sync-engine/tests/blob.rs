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

#[tokio::test]
async fn declarations_isolate_publications_and_apply_the_same_checks_on_disk_and_remote() {
    use sync_engine::blob::{BlobFiles, BlobSource};
    let files = BlobFiles {
        directory: "photos",
        inventory: "photos.sha256",
        min_bytes: 4,
    };
    let other = BlobFiles {
        directory: "clips",
        inventory: "clips.sha256",
        min_bytes: 8,
    };
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let folder = root.join(files.directory);
    fs::write(&folder, b"not a folder").unwrap();
    assert!(files.ids(root).is_err());
    fs::remove_file(&folder).unwrap();
    fs::create_dir(&folder).unwrap();
    let store = BlobStore::new(Arc::new(InMemory::new()), Path::from("prefix"));
    let bytes = b"data";
    let id = digest(bytes);
    fs::write(folder.join(&id), bytes).unwrap();
    let deadline = std::time::Duration::from_secs(2);
    let local = BlobSource::Local(root.to_owned());
    assert_eq!(
        local.read(files, id.clone(), deadline).await.unwrap(),
        bytes
    );
    let cloud = BlobSource::Cloud(store.clone());
    // A local file already exists. An unpublished bucket must still
    // report a miss so an incomplete migration cannot go unnoticed.
    assert_eq!(
        cloud
            .clone()
            .read(files, id.clone(), deadline)
            .await
            .unwrap_err()
            .kind(),
        ErrorKind::NotFound
    );
    files.publish(root, &store).await.unwrap();
    assert_eq!(
        cloud.read(files, id.clone(), deadline).await.unwrap(),
        bytes
    );
    assert_eq!(files.remote(&store, &id).await.unwrap(), bytes);
    assert!(other.remote(&store, &id).await.is_err());
    assert_eq!(other.missing(root, &[]).unwrap(), None);
    assert!(files
        .missing(root, std::slice::from_ref(&id))
        .unwrap()
        .unwrap()
        .is_empty());

    fs::write(folder.join(&id), b"changed").unwrap();
    assert!(files.publish(root, &store).await.is_err());
    assert_eq!(files.missing(root, &[]).unwrap().unwrap(), [id].into());
    assert_eq!(files.remote(&store, &digest(bytes)).await.unwrap(), bytes);
    fs::write(folder.join("unexpected"), b"unrelated").unwrap();
    assert!(files.ids(root).is_err());
}

// Each process gets a private environment. Changing the parent's SDK
// variables would race other tests that build storage clients in parallel.
#[test]
fn host_selects_the_blob_provider() {
    use std::process::Command;
    use sync_engine::blob::BlobSource;
    const SETTING: &str = "TEST_BUCKET_URL";
    if let Ok(expected) = std::env::var("TEST_BUCKET_EXPECT") {
        let source = BlobSource::from_env(std::path::Path::new("."), SETTING);
        match expected.as_str() {
            "cloud" => assert!(matches!(source, Ok(BlobSource::Cloud(_)))),
            "local" => assert!(matches!(source, Ok(BlobSource::Local(_)))),
            _ => assert!(source.is_err()),
        }
        return;
    }
    let check = |url: Option<&std::ffi::OsStr>, expected: &str| {
        let mut child = Command::new(std::env::current_exe().unwrap());
        // Keep the test runner and LLVM settings, but never inherit a
        // developer's provider credentials, endpoints or SDK overrides.
        for (key, _) in std::env::vars_os() {
            if ["AWS_", "GOOGLE_", "AZURE_"]
                .iter()
                .any(|prefix| key.to_string_lossy().starts_with(prefix))
            {
                child.env_remove(key);
            }
        }
        child
            .args(["--exact", std::thread::current().name().unwrap()])
            .env("TEST_BUCKET_EXPECT", expected)
            .env("AWS_REGION", "us-east-1")
            .env("GOOGLE_SKIP_SIGNATURE", "true")
            .env("AZURE_STORAGE_ACCOUNT_NAME", "example")
            .env_remove(SETTING);
        if let Some(url) = url {
            child.env(SETTING, url);
        }
        assert!(child.status().unwrap().success());
    };
    check(None, "local");
    for url in ["s3://bucket", "gs://bucket", "az://container"] {
        check(Some(url.as_ref()), "cloud");
    }
    for url in ["", "file:///tmp", "s3://user@bucket"] {
        check(Some(url.as_ref()), "invalid");
    }
    #[cfg(unix)]
    {
        use std::os::unix::ffi::OsStrExt;
        check(Some(std::ffi::OsStr::from_bytes(&[0xff])), "invalid");
    }
}
