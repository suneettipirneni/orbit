//! Anki checks the live collection. A sync replica also has notes that
//! are intentionally invisible to the reviewer.
//!
//!   confirmed A -> offline edit B -> offline edit C (visible)
//!          |              |               |
//!        shadow        outbox          CheckMedia
//!
//! B might become a recoverable alternative even though neither the old
//! nor the current row mentions its image. Inspect the original encrypted
//! changes, including both sides of deletes, without sending fields or
//! the collection key across the bridge. Only explicit maintenance pays
//! for this scan. No additional index must be kept in sync on each grade.

mod templates;

use super::{
    packet::{self, Packet},
    replica::{inspect, ReplicaState},
};
use crate::media::snapshot::references;
use rusqlite::{Connection, Error::InvalidQuery, Result};
use serde_json::{json, Value};
use std::collections::{BTreeSet, HashSet};
use unicase::UniCase;
use unicode_normalization::UnicodeNormalization;

type Candidates = HashSet<UniCase<String>>;

// A spelling difference is not proof that these are different files.
// On a case-sensitive volume this may retain an extra copy. On a Mac
// the two spellings can open the very same attachment.
fn identity(name: &str) -> UniCase<String> {
    UniCase::new(name.nfc().collect())
}

pub(super) fn eligible(db: &Connection, mut names: Vec<String>) -> Result<Value> {
    let mut candidates = names.iter().map(|name| identity(name)).collect();
    templates::live(db, &mut candidates)?;
    match inspect(db)? {
        ReplicaState::Local => {}
        ReplicaState::Incomplete => return Err(InvalidQuery),
        ReplicaState::Paired { .. } => {
            if db.prepare("SELECT 1 FROM orbit_fragments")?.exists([])? {
                // An incomplete packet might reference any attachment.
                return Ok(json!({"names": [], "incomplete": true}));
            }
            protect_history(db, &mut candidates)?;
        }
    }
    names.retain(|name| candidates.contains(&identity(name)));
    Ok(json!({"names": names}))
}

fn protect_history(db: &Connection, candidates: &mut Candidates) -> Result<()> {
    let mut jobs = db.prepare("SELECT DISTINCT name FROM orbit_media_jobs")?;
    for name in jobs.query_map([], |row| row.get::<_, String>(0))? {
        candidates.remove(&identity(&name?));
    }

    let mut shadow =
        db.prepare("SELECT kind,confirmed FROM orbit_shadow WHERE kind IN ('notes','templates')")?;
    let mut rows = shadow.query([])?;
    while let Some(row) = rows.next()? {
        let value = serde_json::from_str(&row.get::<_, String>(1)?).map_err(|_| InvalidQuery)?;
        protect(&row.get::<_, String>(0)?, &value, candidates)?;
    }

    // Use the durable log, not the paginated inbox. A locally dismissed
    // conflict can return if its resolution loses a race. Keep protecting
    // it while the alternative still exists in the recovery journal.
    let secret = packet::secret(db)?;
    let mut query = db.prepare(
        "SELECT id,body FROM orbit_conflicts UNION ALL SELECT id,body FROM orbit_outbox",
    )?;
    let mut rows = query.query([])?;
    while !candidates.is_empty() {
        let Some(row) = rows.next()? else { break };
        let packet = Packet {
            id: row.get(0)?,
            body: row.get(1)?,
        };
        for change in packet::open(&secret, &packet)?.changes {
            protect(&change.table, &change.before, candidates)?;
            protect(&change.table, &change.after, candidates)?;
        }
    }
    Ok(())
}

fn protect(table: &str, row: &Value, candidates: &mut Candidates) -> Result<()> {
    if row.is_null() {
        return Ok(());
    }
    match table {
        "templates" => return templates::saved(row, candidates),
        "notes" => {}
        _ => return Ok(()),
    }
    // The note row uses the same field slot and media parser as journal
    // capture. A malformed row must stop cleanup, never imply zero uses.
    let mut files = BTreeSet::new();
    references(row[6].as_str().ok_or(InvalidQuery)?, &mut files);
    for name in files {
        candidates.remove(&identity(&name));
    }
    Ok(())
}
