use sync_engine::policy::{Policy, Rule};
const RULES: &[Rule] = &[Rule::new(
    "00000000000000000000000000000001",
    2,
    Policy::Conditional,
)];
use rusqlite::Connection;
use sync_engine::log::Log;

#[test]
fn inspecting_an_archive_never_backfills_missing_history() {
    let directory = std::env::temp_dir().join(format!("sync-storage-{}", std::process::id()));
    std::fs::create_dir(&directory).unwrap();
    for name in ["collection", "media"] {
        let path = directory.join(name);
        if name == "media" {
            Log::open_media(&path).unwrap();
        } else {
            Log::open_collection(&path, RULES).unwrap();
        }
        let copy = Connection::open(path).unwrap();
        assert_eq!(Log::backup_position(&copy).unwrap(), 0);
        copy.execute("INSERT INTO changes VALUES(1,'op','body')", [])
            .unwrap();
        copy.execute_batch("PRAGMA query_only=ON").unwrap();
        let error = Log::backup_position(&copy).unwrap_err();
        assert!(error.to_string().contains("positions disagree"));
    }
    std::fs::remove_dir_all(directory).unwrap();
}
