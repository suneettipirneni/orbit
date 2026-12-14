//! Large grades travel in fragments. Capture a bounded local projection
//! while the grade is already in memory. Its lifetime matches the logical
//! outbox operation, including across restarts and partial uploads.
//!
//! An answer can include large custom data, even when its effect on daily
//! totals is tiny. A peer can delete that card before the final piece of
//! the answer comes back. Save just enough information at grading time to
//! undo its contribution without opening or reassembling the full transfer
//! while the user is waiting for the next card.

use super::{
    fragments,
    packet::{self, Packet},
    review_contribution::Contribution,
    rows::Change,
    versions,
};
use rusqlite::{params, Connection, Error::InvalidQuery, Result};
use std::collections::HashSet;

pub(super) fn save(db: &Connection, op: &str, changes: &[Change]) -> Result<()> {
    if let Some(grade) = Contribution::from_projected(changes)? {
        let data = serde_json::to_vec(&grade).map_err(|_| InvalidQuery)?;
        db.prepare_cached("INSERT INTO orbit_large_reviews VALUES(?1,?2)")?
            .execute(params![op, data])?;
    }
    Ok(())
}

pub(super) fn install(db: &Connection) -> Result<()> {
    if db.table_exists(None, "orbit_large_reviews")? {
        return Ok(());
    }
    db.execute_batch(
        "CREATE TABLE orbit_large_reviews(
            op TEXT PRIMARY KEY, contribution BLOB NOT NULL
         ) WITHOUT ROWID;",
    )?;
    // A pre-upgrade profile can have pending answers. Restrict the
    // one-time rebuild to candidate cards with a visible pending log.
    // A card imported offline has no confirmed base. Its first proposal
    // is the creation, so skip it even if the import included history.
    if !db
        .prepare("SELECT 1 FROM orbit_outbox WHERE octet_length(body)>?")?
        .exists([fragments::SIZE])?
    {
        return Ok(());
    }
    let secret = packet::secret(db)?;
    let mut cards = db.prepare(
        "SELECT DISTINCT c.k, c.confirmed='null' FROM orbit_shadow s
         JOIN revlog r ON r.id=json_extract(s.k,'$[0]')
         JOIN orbit_shadow c ON c.kind='cards' AND c.k=json_array(r.cid)
         WHERE s.kind='revlog' AND (c.confirmed!='null' OR c.pending>1)",
    )?;
    let mut candidates = db.prepare(
        "SELECT o.id FROM orbit_proposals p JOIN orbit_outbox o ON o.id=p.op
         WHERE p.resource=?1 AND octet_length(o.body)>?2
           AND (NOT ?3 OR p.seq>(SELECT min(seq) FROM orbit_proposals WHERE resource=?1))",
    )?;
    let mut seen = HashSet::new();
    let mut rows = cards.query([])?;
    while let Some(row) = rows.next()? {
        let schedule = versions::schedule_resource(&secret, &row.get::<_, String>(0)?);
        let created: bool = row.get(1)?;
        let mut ops = candidates.query(params![schedule, fragments::SIZE, created])?;
        while let Some(op) = ops.next()? {
            let id: String = op.get(0)?;
            if !seen.insert(id.clone()) {
                continue;
            }
            let body = db
                .prepare_cached("SELECT body FROM orbit_outbox WHERE id=?")?
                .query_row([&id], |r| r.get(0))?;
            let packet = Packet { id, body };
            let payload = packet::open(&secret, &packet)?;
            if payload.projected {
                save(db, &packet.id, &payload.changes)?;
            }
        }
    }
    Ok(())
}
