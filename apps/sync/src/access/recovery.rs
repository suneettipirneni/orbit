//! Restoring older data must never grant a device access just because it
//! still has an old credential. A surviving registry can supply later
//! revocations even when damage to the collection makes it unusable.
//!
//! ```text
//! archived device     surviving registry      restored device
//! revoked             any matching device     revoked
//! active              revoked                 revoked
//! active              active                  paused for owner review
//! absent              any                     absent
//! present             absent                  abort the restore
//! ```
//!
//! Compare entire credential verifiers. The short ID shown to an owner is
//! only unique within one registry. Wall clocks can move backwards, so the
//! presence of a revocation matters more than its recorded timestamp.

use rusqlite::Connection;

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

pub(crate) fn restrict(copy: &mut Connection, source: Option<&mut Connection>) -> Result<usize> {
    let target = copy.transaction()?;
    let mut carried = 0;
    if let Some(registry) = source {
        // Pin one read transaction across validation and every lookup.
        // SQLite includes committed WAL entries even after a relay crash.
        let current = registry.transaction()?;
        let check: String = current.query_row("PRAGMA quick_check", [], |row| row.get(0))?;
        if check != "ok" || owner(&current)? != owner(&target)? {
            return Err("Damaged access registry or different enrollment owner.".into());
        }
        carried = carry_revocations(&target, &current)?;
    }
    // Every invitation may have been used after the backup. Even a device
    // present in both copies needs explicit confirmation before it can sync.
    target.execute_batch(
        "UPDATE grants SET seen=0 WHERE role='device' AND revoked IS NULL;
         UPDATE grants SET revoked=unixepoch() WHERE role='invite' AND revoked IS NULL;",
    )?;
    target.commit()?;
    Ok(carried)
}

fn owner(db: &Connection) -> Result<String> {
    let verifier: String = db.query_row(
        "SELECT min(verifier) FROM grants WHERE role='owner'
         HAVING count(*)=1 AND count(revoked)=0",
        [],
        |row| row.get(0),
    )?;
    if !super::valid(&verifier) {
        return Err("Invalid access registry owner.".into());
    }
    Ok(verifier)
}

fn carry_revocations(target: &Connection, current: &Connection) -> Result<usize> {
    let mut devices = target.prepare("SELECT verifier FROM grants WHERE role='device'")?;
    let mut lookup =
        current.prepare("SELECT revoked FROM grants WHERE verifier=?1 AND role='device'")?;
    let mut revoke = target.prepare(
        "UPDATE grants SET revoked=?2 WHERE verifier=?1 AND role='device' AND revoked IS NULL",
    )?;
    // Finish reading the device list before modifying the same table. SQLite
    // does not promise stable scan results across writes on one connection.
    let ids = devices
        .query_map([], |row| row.get::<_, String>(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let mut count = 0;
    for id in ids {
        let revoked: Option<i64> = lookup
            .query_row([&id], |row| row.get(0))
            .map_err(|_| "The supplied registry does not cover every archived device.")?;
        if let Some(time) = revoked {
            count += revoke.execute(rusqlite::params![id, time])?;
        }
    }
    Ok(count)
}
