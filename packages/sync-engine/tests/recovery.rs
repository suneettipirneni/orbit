//! Integration tests exercise the public API on both sides of a restart.
//! Only the tests that require a second SQLite connection touch disk.

mod recovery {
    mod archive;
    mod blobs;
    mod checkpoints;
    mod media;
    mod transfers;

    use std::path::PathBuf;

    // Own a separate directory so SQLite's WAL and shared memory files
    // are also cleaned up on a failed assertion. Declare this before the
    // connections so Rust drops those first, including during unwinding.
    struct Database(PathBuf);

    impl Database {
        fn new(label: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("sync-{label}-{}", std::process::id()));
            std::fs::create_dir(&dir).unwrap();
            Self(dir)
        }

        fn path(&self) -> PathBuf {
            self.0.join("log.sqlite")
        }
    }

    impl Drop for Database {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }
}
