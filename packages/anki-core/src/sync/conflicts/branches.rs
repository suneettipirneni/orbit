//! A rejected learning step can have successors made while offline.
//! Index the immutable predecessor edges, independent of any provisional
//! decisions on this device. Only the newest unresolved step is listed.
//!
//! Suppose both devices started from the same card. The Mac tapped Good.
//! Offline, the phone tapped Again and later Hard on the learning step.
//!
//! ```text
//! start -> Good             accepted schedule
//!       -> Again -> Hard    one alternative history
//! ```
//!
//! Hard makes sense only after Again. Follow the previous operation named
//! by each answer so the user can compare them as a sequence. Two grades
//! close together in time can belong to different histories. A decision
//! already saved for a step also ends the search for older steps.

use super::{decrypt, reviews, Change, Packet};
use crate::sync::versions;
use rusqlite::{params, Connection, OptionalExtension, Result};

// Bound work per inbox entry. Longer runs remain separate comparisons.
// No time or rating heuristic may join independent proposed schedules.
const MAX_STEPS: i64 = 64;

pub(in crate::sync) fn install(db: &Connection) -> Result<()> {
    let installed = db.table_exists(None, "orbit_review_links")?;
    db.execute_batch(
        "
        CREATE UNIQUE INDEX IF NOT EXISTS orbit_conflict_id ON orbit_conflicts(id);
        CREATE TABLE IF NOT EXISTS orbit_review_links(
          child TEXT PRIMARY KEY, parent TEXT UNIQUE NOT NULL, depth INTEGER NOT NULL
        ) WITHOUT ROWID;
        CREATE TEMP VIEW IF NOT EXISTS orbit_open_conflicts AS
          SELECT c.cursor,c.id,c.body FROM orbit_conflicts c
          WHERE NOT EXISTS(SELECT 1 FROM orbit_resolutions r WHERE r.id=c.id)
            AND NOT EXISTS(
              SELECT 1 FROM orbit_review_links l WHERE l.parent=c.id
              AND NOT EXISTS(SELECT 1 FROM orbit_resolutions r WHERE r.id=l.child)
            );",
    )?;
    if !installed {
        // Upgrade inside the same transaction as table creation. Only
        // decode candidates with a predecessor in the conflict journal.
        let mut stmt = db.prepare("SELECT cursor,id,body FROM orbit_conflicts ORDER BY cursor")?;
        let mut rows = stmt.query([])?;
        while let Some(row) = rows.next()? {
            let packet = Packet {
                id: row.get(1)?,
                body: row.get(2)?,
            };
            if let Some((_, parent)) = versions::single_claim(&packet.body)? {
                if db
                    .prepare_cached("SELECT 1 FROM orbit_conflicts WHERE id=?1")?
                    .exists([parent])?
                {
                    link(db, row.get(0)?, &packet, &decrypt(db, &packet)?)?;
                }
            }
        }
    }
    Ok(())
}

pub(in crate::sync) fn link(
    db: &Connection,
    cursor: i64,
    packet: &Packet,
    changes: &[Change],
) -> Result<()> {
    let Some(card) = reviews::review_card(changes) else {
        return Ok(());
    };
    let Some((resource, parent)) = versions::single_claim(&packet.body)? else {
        return Ok(());
    };
    let prior = db
        .prepare_cached(
            "SELECT c.body, coalesce(l.depth,1) FROM orbit_conflicts c
         LEFT JOIN orbit_review_links l ON l.child=c.id WHERE c.id=?1 AND c.cursor<?2",
        )?
        .query_row(params![parent, cursor], |r| {
            Ok((
                Packet {
                    id: parent.into(),
                    body: r.get(0)?,
                },
                r.get::<_, i64>(1)?,
            ))
        })
        .optional()?;
    let Some((prior, depth)) = prior else {
        return Ok(());
    };
    if depth >= MAX_STEPS || versions::single_claim(&prior.body)?.map(|c| c.0) != Some(resource) {
        return Ok(());
    }
    let previous = decrypt(db, &prior)?;
    if reviews::review_card(&previous)
        .is_some_and(|old| old.key == card.key && old.after == card.before)
    {
        // A fork from the same predecessor must stay a separate proposal.
        db.prepare_cached(
            "INSERT INTO orbit_review_links(child,parent,depth)
          VALUES(?1,?2,?3) ON CONFLICT(parent) DO NOTHING",
        )?
        .execute(params![packet.id, parent, depth + 1])?;
    }
    Ok(())
}

pub(super) struct Step {
    pub packet: Packet,
    pub changes: Vec<Change>,
    pub labels: crate::sync::field_labels::Labels,
}

// A concurrently resolved prefix can leave a new suffix for comparison.
// Never reach through a saved decision to reinstate an archived grade.
pub(super) fn load(db: &Connection, packet: Packet) -> Result<Vec<Step>> {
    let mut steps = vec![];
    let mut current = Some(packet);
    let mut previous = db.prepare_cached(
        "SELECT c.id,c.body FROM orbit_review_links l
         JOIN orbit_conflicts c ON c.id=l.parent WHERE l.child=?1
         AND NOT EXISTS(SELECT 1 FROM orbit_resolutions r WHERE r.id=c.id)",
    )?;
    while let Some(packet) = current {
        if steps.len() >= MAX_STEPS as usize {
            return Err(rusqlite::Error::InvalidQuery);
        }
        let payload = crate::sync::packet::open(&crate::sync::packet::secret(db)?, &packet)?;
        let changes = payload.changes;
        for change in &changes {
            change.spec()?;
        }
        current = previous
            .query_row([&packet.id], |r| {
                Ok(Packet {
                    id: r.get(0)?,
                    body: r.get(1)?,
                })
            })
            .optional()?;
        steps.push(Step {
            packet,
            changes,
            labels: payload.labels,
        });
    }
    steps.reverse();
    Ok(steps)
}
