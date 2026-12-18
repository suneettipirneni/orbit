use super::{pin, LIVE};
use rusqlite::{Connection, MAIN_DB};
use std::{
    env, fs,
    time::{SystemTime, UNIX_EPOCH},
};

// A fast machine could finish a tiny backup before the test gets to
// make a concurrent edit. Split the operation exactly where the CLI
// releases the writer reservations. All three real databases must now
// accept new commits, yet none of those commits may enter this copy.
#[test]
fn writes_after_pin_wait_for_the_next_backup() {
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let root = env::temp_dir().join(format!("orbit-pin-{}-{nonce}", std::process::id()));
    fs::create_dir(&root).unwrap();
    for name in LIVE {
        let db = Connection::open(root.join(name)).unwrap();
        db.execute_batch(
            "PRAGMA journal_mode=WAL;
             CREATE TABLE events(id INTEGER PRIMARY KEY);
             INSERT INTO events VALUES(1);",
        )
        .unwrap();
    }

    let first = pin(&root).unwrap();
    for name in LIVE {
        let writer = Connection::open(root.join(name)).unwrap();
        writer.busy_timeout(std::time::Duration::ZERO).unwrap();
        writer.execute("INSERT INTO events VALUES(2)", []).unwrap();
    }
    let second = pin(&root).unwrap();
    for (round, readers) in [first, second].into_iter().enumerate() {
        for (reader, name) in readers.into_iter().zip(LIVE) {
            let path = root.join(format!("{round}-{name}"));
            reader.backup(MAIN_DB, &path, None).unwrap();
            let db = Connection::open(path).unwrap();
            let saved: usize = db
                .query_row("SELECT count(*) FROM events", [], |row| row.get(0))
                .unwrap();
            assert_eq!(saved, round + 1);
        }
    }
    fs::remove_dir_all(root).unwrap();
}
