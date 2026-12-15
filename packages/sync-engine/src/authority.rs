//! Each value that can change independently is a resource. A resource
//! has a current version (its head), identified by the last operation
//! allowed to change it. A proposed edit declares which version it started
//! from (its parent). Comparing the two detects edits made while offline.
//!
//! A log position answers "what came next across the whole collection?"
//! A resource version answers "has this particular value changed since I
//! read it?" An unrelated edit can advance the log without making
//! this resource stale.
//!
//! Example with a conditional claim on one resource. Each
//! letter stands for an opaque token. No plaintext is needed.
//!
//! ```text
//! initial head P
//!    +-- writer A proposes A(parent P)   -> accepted   head A
//!    +-- writer B proposes B(parent P)   -> conflict   head A
//!              +-- C(parent B)      -> conflict   head A
//! ```
//!
//! All three decisions advance the log cursor. Only A advances this
//! resource. Accepting C against A would silently apply a value computed
//! from a different history. Devices retain B and C for comparison.
//!
//! The relay checks declared dependencies. Only a replica with the key
//! can verify that these claims describe the decrypted changes. Keep this
//! decision logic aligned with the replica's version verifier.

mod containers;
mod header;

pub(crate) use header::upload_header;
#[cfg(test)]
pub(crate) mod fixtures;
use crate::policy::{resolve, Policy, Rules};
use header::WIDTH;

use crate::log::storage_error;
use http::StatusCode;
use rusqlite::{params, Connection, OptionalExtension};

const SEED: &str = "000000000000000000000000";

pub fn install(db: &Connection) -> rusqlite::Result<()> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS versions(
        resource TEXT PRIMARY KEY, op TEXT NOT NULL
    ) STRICT;",
    )
}

pub(crate) fn decide_with(
    rules: Rules,
    protocol: u8,
    db: &Connection,
    id: &str,
    header: &str,
) -> Result<&'static str, StatusCode> {
    if id == SEED {
        return Err(StatusCode::BAD_REQUEST);
    }
    let policy = resolve(rules, header, protocol)?;
    let start = containers::end(policy, header)?;
    if start > header.len() || !(header.len() - start).is_multiple_of(WIDTH) {
        return Err(StatusCode::BAD_REQUEST);
    }
    let guards = containers::check(db, id, policy, &header[..start])?;
    let mut read = db
        .prepare_cached("SELECT op FROM versions WHERE resource=?1")
        .map_err(storage_error)?;
    let mut previous = "";
    let mut stale = false;
    for offset in (start..header.len()).step_by(WIDTH) {
        let resource = &header[offset..offset + 32];
        let parent = &header[offset + 32..offset + WIDTH];
        if resource <= previous || parent == id {
            return Err(StatusCode::BAD_REQUEST);
        }
        previous = resource;
        let current: Option<String> = read
            .query_row([resource], |r| r.get(0))
            .optional()
            .map_err(storage_error)?;
        if current.as_deref().unwrap_or(SEED) != parent {
            stale = true;
        }
    }
    // A stale parent is a durable conflict, not a failed HTTP request.
    // Keep its bytes for comparison. Dependent offline edits cannot build
    // on this rejected ID, even if they arrived in the same batch.
    // Scalar assignments and additions are replayed in server order. A conditional
    // transaction instead retains its stale alternative for comparison.
    let Some(advances) = guards else {
        return Ok("conflict");
    };
    if stale && !matches!(policy, Policy::Assign | Policy::Additive) {
        return Ok("conflict");
    }
    // A check-only command depends on the current version but does
    // not consume it. A later exclusive write can still cite that head.
    if policy == Policy::CheckOnly {
        return Ok("accepted");
    }
    let mut put = db
        .prepare_cached("INSERT OR REPLACE INTO versions VALUES(?1,?2)")
        .map_err(storage_error)?;
    for advance in advances {
        advance.commit(&mut put)?;
    }
    for offset in (start..header.len()).step_by(WIDTH) {
        put.execute(params![&header[offset..offset + 32], id])
            .map_err(storage_error)?;
    }
    Ok(if stale { "rebased" } else { "accepted" })
}

#[cfg(test)]
fn decide(db: &Connection, id: &str, header: &str) -> Result<&'static str, StatusCode> {
    decide_with(fixtures::RULES, 6, db, id, header)
}

#[cfg(test)]
mod tests {
    use super::*;
    use fixtures::*;

    #[test]
    fn invalid_claims_cannot_establish_a_version() {
        let db = Connection::open_in_memory().unwrap();
        install(&db).unwrap();
        let id = "1".repeat(24);
        let prefix = format!("{MAGIC}00000001");
        let claim = format!("{prefix}{:032x}", 1);
        for (writer, header) in [
            (SEED, format!("{claim}{SEED}")),
            (&id, format!("{claim}{id}")),
            (&id, format!("{claim}00")),
        ] {
            assert_eq!(decide(&db, writer, &header), Err(StatusCode::BAD_REQUEST));
        }
        assert_eq!(decide(&db, &id, &format!("{claim}{SEED}")), Ok("accepted"));
    }

    #[test]
    fn checks_share_the_parent_but_only_one_exclusive_write_can_advance_it() {
        let db = Connection::open_in_memory().unwrap();
        install(&db).unwrap();
        let claim = format!("00000001{:032x}{SEED}", 1);
        let wake = format!("{CHECK}{claim}");
        let answer = format!("{MAGIC}{claim}");
        for (n, header, expected) in [
            (1, &wake, "accepted"),
            (2, &wake, "accepted"),
            (3, &answer, "accepted"),
            (4, &wake, "conflict"),
            (5, &answer, "conflict"),
        ] {
            assert_eq!(decide(&db, &format!("{n:024x}"), header).unwrap(), expected);
        }
    }

    #[test]
    fn a_conditional_batch_cannot_partially_advance_a_fresh_head() {
        let db = Connection::open_in_memory().unwrap();
        install(&db).unwrap();
        let first = "1".repeat(24);
        let second = "2".repeat(24);
        let fresh = format!("{:032x}{SEED}", 1);
        let stale = format!("{:032x}{SEED}", 2);
        let one = format!("{ADD}00000001{stale}");
        assert_eq!(decide(&db, &first, &one).unwrap(), "accepted");
        let both = format!("00000002{fresh}{stale}");
        assert_eq!(
            decide(&db, &second, &format!("{DELTA}{both}")).unwrap(),
            "conflict"
        );
        let count = || {
            db.query_row(
                "SELECT count(*) FROM versions WHERE op=?1",
                [&second],
                |r| r.get::<_, i64>(0),
            )
            .unwrap()
        };
        assert_eq!(count(), 0);
        assert_eq!(
            decide(&db, &second, &format!("{ADD}{both}")).unwrap(),
            "rebased"
        );
        assert_eq!(count(), 2);
    }
}
