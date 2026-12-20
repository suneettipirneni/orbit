//! Compiled only into the test writer. Crash inside SQLite, while the
//! native grade call still owns the collection lock. At either stop the
//! JS or Swift caller has received neither a result nor a notification.
//!
//!    schedule + history + packet + ticket (still all provisional)
//!        |
//!        +-- commit hook ----> kill before SQLite can accept the commit
//!        |
//!        +-- write-ahead log (WAL) gains its commit record
//!        |
//!        +-- WAL hook -------> kill before SQLite returns to Anki
//!
//! Install the hooks only after the receipt INSERT. Startup, schema
//! upgrades and preparing a question can commit unrelated transactions.
//! Never execute SQL from either callback. The WAL hook takes the place
//! of auto-checkpointing only for this final transaction.

use rusqlite::{Connection, Error::InvalidQuery, Result};

#[cfg(not(any(target_os = "macos", all(target_os = "ios", target_abi = "sim"))))]
compile_error!("Grade crash tests require macOS or the iOS simulator.");

pub(super) fn arm(db: &Connection) -> Result<()> {
    if db.is_autocommit() {
        return Err(InvalidQuery);
    }
    match std::env::var("ORBIT_TEST_GRADE_STOP").as_deref() {
        Ok("before") => db.commit_hook(Some(|| -> bool { stop("before") })),
        Ok("after") => db.wal_hook(Some(|_, _| stop("after"))),
        _ => return Err(InvalidQuery),
    }
    Ok(())
}

fn stop(phase: &str) -> ! {
    // Require this exact marker in addition to an abrupt exit. A loader
    // failure or a crash earlier in the scheduler must fail the test.
    eprintln!("orbit-grade-stop:{phase}");
    // SAFETY: raise targets only the disposable process executing this
    // callback. SIGKILL cannot run shutdown handlers or close SQLite.
    unsafe { libc::raise(libc::SIGKILL) };
    std::process::abort()
}
