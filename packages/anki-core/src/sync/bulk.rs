//! Pure imports can publish with set-based SQL. Staging uses temporary
//! tables on the owning connection, invisible to exports and review queries.
//! Never hold a transaction open while another command can run.
//!
//! Think of staging as building a candidate set of inserts. Card queries
//! continue to see the old collection, and grades can interleave with work.
//!
//! ```text
//! decode -> stage a slice -> yield -> stage more -> check live IDs
//!                                                   |
//!                                   ordinary merge or atomic insert
//! ```
//!
//! The final check is essential. An ID that was free at decode time can
//! be occupied by a local edit before publication. A fast path must reach
//! the same decision as processing the import through ordinary replay.

use super::{
    apply::Decoded,
    rows::{Change, TABLES},
};
use rusqlite::{params_from_iter, Connection, Error::InvalidQuery, Result};
use std::time::{Duration, Instant};

// Bound work by both time and count. Even a very fast device must let
// local commands run between large batches.
const BUDGET: Duration = Duration::from_millis(2);
const KEY_BATCH: usize = 8192;
const ROW_BATCH: usize = 1024;

pub(super) fn eligible(decoded: &Decoded) -> bool {
    decoded.claims.initial
        && decoded.changes.iter().any(staged)
        && decoded.changes.iter().all(|change| {
            change.before.is_null()
                && change.after.is_array()
                && match change.table.as_str() {
                    "cards" | "notes" | "decks" => change.key[0].is_i64(),
                    "orbit_resolutions" | "tags" => change.key[0].is_string(),
                    _ => false,
                }
        })
}

// Only the actual inserts use set-based publication. Keep the decision,
// deck names and tag registrations on the ordinary reconciliation path
// so the whole operation still has one commit and one conflict outcome.
pub(super) fn staged(change: &Change) -> bool {
    matches!(change.table.as_str(), "cards" | "notes")
}

pub(super) fn clear(db: &Connection) -> Result<()> {
    db.execute_batch(
        "DROP TABLE IF EXISTS temp.orbit_new_keys;
        DROP TABLE IF EXISTS temp.orbit_new_cards;
        DROP TABLE IF EXISTS temp.orbit_new_notes;",
    )
}

#[derive(Default)]
pub(super) struct Stage {
    keys: usize,
    rows: usize,
}

impl Stage {
    pub fn advance(&mut self, db: &Connection, decoded: &mut Decoded) -> Result<bool> {
        let start = Instant::now();
        if self.keys == 0 && self.rows == 0 {
            clear(db)?;
            db.execute_batch("CREATE TEMP TABLE orbit_new_keys(resource TEXT)")?;
            for table in TABLES
                .iter()
                .filter(|t| matches!(t.name, "cards" | "notes"))
            {
                let name = table.name;
                db.execute_batch(&format!(
                    "CREATE TEMP TABLE orbit_new_{name} AS SELECT {} FROM main.{name} WHERE 0;
                     CREATE UNIQUE INDEX temp.orbit_new_{name}_id ON orbit_new_{name}(id)",
                    table.columns
                ))?;
            }
        }
        // Check elapsed time in small batches. The caller yields to pending
        // grades and navigation between these short, independent writes.
        let tx = db.unchecked_transaction()?;
        let mut insert = tx.prepare_cached("INSERT INTO temp.orbit_new_keys VALUES(?)")?;
        for key in decoded
            .claims
            .keys
            .iter_mut()
            .skip(self.keys)
            .take(KEY_BATCH)
        {
            insert.execute([&*key])?;
            // The verified token now lives in SQLite. Release the allocation
            // during this slice, rather than freeing every key at commit.
            drop(std::mem::take(key));
            self.keys += 1;
            if self.keys.is_multiple_of(256) && start.elapsed() >= BUDGET {
                break;
            }
        }
        drop(insert);
        let end = decoded.changes.len().min(self.rows + ROW_BATCH);
        while self.keys == decoded.claims.keys.len() && self.rows < end {
            let change = &decoded.changes[self.rows];
            if staged(change) {
                let spec = change.spec()?;
                let cells = spec.cells(&change.after)?;
                let marks = vec!["?"; cells.len()].join(",");
                tx.prepare_cached(&format!(
                    "INSERT INTO temp.orbit_new_{} VALUES ({marks})",
                    spec.name
                ))?
                .execute(params_from_iter(cells))?;
            }
            self.rows += 1;
            if self.rows.is_multiple_of(64) && start.elapsed() >= BUDGET {
                break;
            }
        }
        tx.commit()?;
        Ok(self.rows == decoded.changes.len() && self.keys == decoded.claims.keys.len())
    }
}

// The user could have edited a row during staging. Only skip per-row merge
// if every imported card and note still has an empty confirmed pre-image.
pub(super) fn can_publish(db: &Connection, own: bool) -> Result<bool> {
    for name in ["cards", "notes"] {
        let predicate = if own {
            "s.pending IS NULL OR s.pending != 1 OR s.confirmed != 'null'".to_owned()
        } else {
            format!("s.pending IS NOT NULL OR EXISTS(SELECT 1 FROM main.{name} WHERE id=n.id)")
        };
        let collision: bool = db.query_row(
            &format!(
                "SELECT EXISTS(SELECT 1 FROM temp.orbit_new_{name} n
             LEFT JOIN orbit_shadow s ON s.kind='{name}' AND s.k=json_array(n.id)
             WHERE {predicate})"
            ),
            [],
            |r| r.get(0),
        )?;
        if collision {
            return Ok(false);
        }
    }
    Ok(true)
}

pub(super) fn publish(
    db: &Connection,
    own: bool,
    conflict: bool,
    changes: &[Change],
    changed: &mut Vec<String>,
) -> Result<()> {
    // No later local edits exist when the queue has drained. In that
    // case all remaining shadows belong to this just-confirmed import.
    if own
        && !conflict
        && !db.query_row("SELECT EXISTS(SELECT 1 FROM orbit_outbox)", [], |r| {
            r.get::<_, bool>(0)
        })?
    {
        db.execute("DELETE FROM orbit_shadow", [])?;
        return Ok(());
    }
    for table in TABLES
        .iter()
        .filter(|t| matches!(t.name, "cards" | "notes"))
    {
        let name = table.name;
        let columns = table.columns;
        if own {
            db.execute(
                &format!(
                    "DELETE FROM orbit_shadow WHERE kind='{name}' AND k IN
                (SELECT json_array(id) FROM temp.orbit_new_{name})"
                ),
                [],
            )?;
            if conflict {
                let sql = format!(
                    "DELETE FROM main.{name} WHERE id IN (SELECT id FROM temp.orbit_new_{name})"
                );
                db.execute(&sql, [])?;
            }
        } else if !conflict {
            let sql = format!(
                "INSERT INTO main.{name} ({columns}) SELECT {columns} FROM temp.orbit_new_{name}"
            );
            let count = db.execute(&sql, [])?;
            if count != changes.iter().filter(|c| c.table == name).count() {
                return Err(InvalidQuery);
            }
        }
    }
    // Accepted inbound inserts and rolled-back local inserts both change
    // visible rows. Clean local echoes and rejected remote inserts do not.
    if (own && conflict) || (!own && !conflict) {
        changed.extend(
            changes
                .iter()
                .filter(|c| staged(c))
                .map(|c| format!("{}:{}", c.table, c.key)),
        );
    }
    Ok(())
}
