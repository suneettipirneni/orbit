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

mod filters;
mod scripts;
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

struct Candidates {
    imports: crate::media::css::Imports,
    files: HashSet<UniCase<String>>,
    scripted: bool,
}

impl Candidates {
    fn hold_for_script(&mut self) {
        self.scripted = true;
        self.files.clear();
    }
}

// A spelling difference is not proof that these are different files.
// On a case-sensitive volume this may retain an extra copy. On a Mac
// the two spellings can open the very same attachment.
fn identity(name: &str) -> UniCase<String> {
    UniCase::new(name.nfc().collect())
}

pub(super) fn eligible(db: &Connection, mut names: Vec<String>) -> Result<Value> {
    let mut candidates = Candidates {
        imports: crate::media::css::Imports::new(db)?,
        files: names.iter().map(|name| identity(name)).collect(),
        scripted: false,
    };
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
    // CheckMedia already looked for literal filenames. Scan remaining
    // live HTML here too, including local collections with no history.
    // A hold in history means there is no need for a second note scan.
    if !candidates.files.is_empty() {
        let mut query = db.prepare("SELECT flds FROM notes WHERE instr(flds, '<') > 0")?;
        let mut rows = query.query([])?;
        while let Some(row) = rows.next()? {
            if scripts::fields(row.get_ref(0)?.as_str().map_err(|_| InvalidQuery)?) {
                candidates.hold_for_script();
                break;
            }
        }
    }
    names.retain(|name| candidates.files.contains(&identity(name)));
    Ok(json!({"names": names, "scriptedMedia": candidates.scripted}))
}

fn protect_history(db: &Connection, candidates: &mut Candidates) -> Result<()> {
    let mut jobs = db.prepare("SELECT DISTINCT name FROM orbit_media_jobs")?;
    for name in jobs.query_map([], |row| row.get::<_, String>(0))? {
        candidates.files.remove(&identity(&name?));
    }

    let mut shadow = db.prepare(
        "SELECT kind,confirmed FROM orbit_shadow WHERE kind IN ('notes','templates','notetypes')",
    )?;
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
    while !candidates.files.is_empty() {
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
        "templates" | "notetypes" => return templates::saved(table, row, candidates),
        "notes" => {}
        _ => return Ok(()),
    }
    // The note row uses the same field slot and media parser as journal
    // capture. A malformed row must stop cleanup, never imply zero uses.
    let mut files = BTreeSet::new();
    let fields = row[6].as_str().ok_or(InvalidQuery)?;
    if scripts::fields(fields) {
        candidates.hold_for_script();
        return Ok(());
    }
    references(fields, &mut files);
    for name in files {
        candidates.files.remove(&identity(&name));
    }
    Ok(())
}

// This runs only on the confirmed selection. Previewing a large library
// must not copy its files or initialize a journal for a local-only user.
pub(super) fn retain_before_trash(
    db: &Connection,
    names: &[String],
) -> std::result::Result<(), Box<dyn std::error::Error>> {
    match inspect(db)? {
        ReplicaState::Local => Ok(()),
        ReplicaState::Incomplete => Err(InvalidQuery.into()),
        ReplicaState::Paired { .. } => {
            let media =
                std::path::Path::new(db.path().ok_or(InvalidQuery)?).with_extension("media");
            crate::media::archive::before_trash(media, &hex::encode(packet::secret(db)?), names)
        }
    }
}
