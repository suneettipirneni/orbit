//! A restore replaces the winning operation with one or more earlier
//! proposals. Index that ownership locally, using only sealed journal data.
//! Receipt lookup never has to decrypt history or run the scheduler.
//!
//! After a restore, the operation that wrote a history row may differ from
//! the answer that earned credit for it. A session holding the original
//! answer's receipt needs to follow that link. Build the link from verified
//! rows in order. Matching only the timestamp or rating could transfer
//! credit to a different answer that happened to look the same.

use super::{decrypt, reviews, Change, Packet};
use crate::sync::versions;
use rusqlite::{params, Connection, Error::InvalidQuery, Result};

pub(in crate::sync) fn install_receipts(db: &Connection) -> Result<()> {
    if db.table_exists(None, "orbit_review_restores")? {
        return Ok(());
    }
    db.execute_batch(
        "CREATE TABLE orbit_review_restores(
            op TEXT NOT NULL, version TEXT NOT NULL, winner TEXT NOT NULL,
            original INTEGER NOT NULL, cid INTEGER NOT NULL, stamp INTEGER NOT NULL,
            PRIMARY KEY(op,version)
         ) WITHOUT ROWID;
         CREATE INDEX orbit_replaced_review ON orbit_review_restores(winner);",
    )?;
    // Upgrade once. A pending resolution has both a shadow and at least
    // one reserved resource. Avoid decoding ordinary offline backlogs.
    if db
        .prepare("SELECT 1 FROM orbit_resolutions WHERE choice='restore'")?
        .exists([])?
    {
        let mut query = db.prepare(
            "SELECT id,body FROM orbit_decisions
             UNION ALL
             SELECT id,body FROM orbit_outbox
             WHERE EXISTS(SELECT 1 FROM orbit_shadow WHERE kind='orbit_resolutions')
             AND (SELECT count(*) FROM orbit_proposals WHERE op=id)>1",
        )?;
        let mut rows = query.query([])?;
        while let Some(row) = rows.next()? {
            let packet = Packet {
                id: row.get(0)?,
                body: row.get(1)?,
            };
            index_restore(db, &packet, &decrypt(db, &packet)?)?;
        }
    }
    Ok(())
}

// resolve() journals the members and their history writes in the same
// causal order. Check every row against its original encrypted proposal.
// A legacy writer may have dropped an unchanged row. Never guess its owner.
pub(in crate::sync) fn index_restore(
    db: &Connection,
    packet: &Packet,
    changes: &[Change],
) -> Result<()> {
    let members: Vec<_> = changes
        .iter()
        .filter(|c| c.table == "orbit_resolutions" && c.after[1] == "restore")
        .collect();
    let logs: Vec<_> = changes
        .iter()
        .filter(|c| c.table == "revlog" && c.after.is_array())
        .collect();
    if members.is_empty() || members.len() != logs.len() {
        return Ok(());
    }
    let mut lookup = db.prepare_cached("SELECT body FROM orbit_conflicts WHERE id=?")?;
    let mut receipts = vec![];
    for (member, log) in members.into_iter().zip(logs) {
        let id = member.key[0].as_str().ok_or(InvalidQuery)?;
        let proposal = Packet {
            id: id.into(),
            body: lookup.query_row([id], |r| r.get(0))?,
        };
        let Some((schedule, _)) = versions::single_claim(&proposal.body)? else {
            return Ok(());
        };
        let Some(winner) = versions::predecessor(&packet.body, schedule)? else {
            return Ok(());
        };
        let original = decrypt(db, &proposal)?;
        let Some(entry) = reviews::answer(&original) else {
            return Ok(());
        };
        let mut expected = entry.after.clone();
        expected[0] = log.key[0].clone();
        if expected != log.after {
            return Ok(());
        }
        receipts.push((
            id,
            member.after[2].as_str(),
            winner,
            entry.key[0].as_i64(),
            entry.after[1].as_i64(),
            log.key[0].as_i64(),
        ));
    }
    let mut save =
        db.prepare_cached("INSERT OR IGNORE INTO orbit_review_restores VALUES(?1,?2,?3,?4,?5,?6)")?;
    for (id, version, winner, original, cid, stamp) in receipts {
        save.execute(params![id, version, winner, original, cid, stamp])?;
    }
    Ok(())
}
