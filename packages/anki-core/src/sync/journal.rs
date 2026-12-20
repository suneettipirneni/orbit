//! Outbound changes are part of Anki's savepoint. Returning an error here
//! rolls the user's edit back too, so no successful grade can miss the outbox.
//!
//! Three representations of a row can coexist during an offline session.
//!
//! ```text
//! before first edit       A    saved as the initial confirmed shadow
//! after two local edits   C    visible to the scheduler
//! queued changes       A->B, B->C    two sealed operations in order
//! ```
//!
//! Within one savepoint repeated updates collapse to a single before/after
//! pair. Across savepoints they must remain distinct. Incrementing pending
//! without replacing the confirmed value lets reconciliation process a
//! peer operation that the server ordered before either local edit.

use super::{
    library, outbox,
    rollover::Intent,
    rows::{Change, TABLES},
};
use rusqlite::{params, Connection, Error::InvalidQuery, Result};
use serde_json::Value;
use std::collections::BTreeSet;

// Triggers save the first preimage of each touched row. Read final values
// only once at commit to coalesce repeated edits and discard no-ops.
pub(super) fn capture(db: &Connection) -> Result<()> {
    collect(db, false)
}

pub(super) fn capture_observed(db: &Connection) -> Result<()> {
    collect(db, true)
}

fn collect(db: &Connection, observe: bool) -> Result<()> {
    let Captured {
        mut changed,
        attachments,
        intent,
    } = read_changes(db)?;
    if changed.is_empty() {
        return Ok(());
    }
    if observe {
        super::local_changes::record(db, &changed)?;
    }
    let mut shadow = db.prepare_cached(
        "INSERT INTO orbit_shadow VALUES(?1,?2,?3,1)
        ON CONFLICT(kind,k) DO UPDATE SET pending=pending+1",
    )?;
    for change in &changed {
        let mut key = change.key.to_string();
        if change.table == "tags" {
            key = super::tags::shadow_key(db, key)?;
        }
        shadow.execute(params![change.table, key, change.before.to_string()])?;
    }
    outbox::save(db, &mut changed, intent)?;
    crate::media::snapshot::save(db, attachments)
}

struct Captured {
    changed: Vec<Change>,
    attachments: BTreeSet<String>,
    intent: Intent,
}

// The temporary table is a list of keys, not a stream of every SQL
// statement. Pair its earliest values with the final rows inside this
// same transaction. If sealing or saving media fails later, rollback
// also undoes the DELETE at the end of this function.
fn read_changes(db: &Connection) -> Result<Captured> {
    let mut intent = Intent::Edit;
    let mut changed: Vec<Change> = vec![];
    let mut attachments = BTreeSet::new();
    let mut imports = crate::media::css::Imports::new(db)?;
    let mut stmt = db.prepare_cached("SELECT kind,k,prior FROM orbit_touched ORDER BY rowid")?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let table: String = row.get(0)?;
        // Only the automatic day boundary sets this transaction-local
        // marker. A person explicitly unburying a card is a normal edit.
        if table == "rollover" {
            intent = Intent::RestoreQueue;
            continue;
        }
        let k: String = row.get(1)?;
        let prior: Option<String> = row.get(2)?;
        let before: Value =
            serde_json::from_str(prior.as_deref().unwrap_or("null")).map_err(|_| InvalidQuery)?;
        let after = TABLES
            .iter()
            .find(|t| t.name == table)
            .ok_or(InvalidQuery)?
            .read(db, &k)?;
        // A linked restore can replace a grade with an identical history
        // row. Preserve its position in the sequence for receipt ownership.
        let restored = table == "revlog"
            && changed
                .first()
                .is_some_and(|c| c.table == "orbit_resolutions");
        if before == after && !restored {
            continue;
        }
        collect_attachments(&table, &before, &after, &mut attachments, &mut imports)?;
        let key: Value = serde_json::from_str(&k).map_err(|_| InvalidQuery)?;
        if table == "config" {
            let group = key[0].as_str().ok_or(InvalidQuery)?;
            if library::MAPS.contains(&group) {
                library::capture(group, &before, &after, &mut changed)?;
                continue;
            }
            if !super::settings::changed(&key, &before, &after)? {
                continue;
            }
        }
        changed.push(Change {
            table,
            key,
            before,
            after,
        });
    }
    drop(rows);
    db.execute("DELETE FROM orbit_touched", [])?;
    Ok(Captured {
        changed,
        attachments,
        intent,
    })
}

// Template edits can change every card without touching a single note.
// Read the final config once per changed row, never once per rendered card.
//
//   note fields ----+
//   template faces -+--> unique files --> same savepoint as the edit
//   note type CSS --+
//
// A deletion has no new files. A rename that leaves the config unchanged
// should not reopen the files either.
fn collect_attachments(
    table: &str,
    before: &Value,
    after: &Value,
    names: &mut BTreeSet<String>,
    imports: &mut crate::media::css::Imports,
) -> Result<()> {
    use anki_proto::notetypes::notetype;
    use prost::Message;

    if after.is_null() {
        return Ok(());
    }
    // The row projection encodes protobuf columns as hex.
    let bytes = |slot: usize| {
        hex::decode(after[slot].as_str().ok_or(InvalidQuery)?).map_err(|_| InvalidQuery)
    };
    match table {
        "notes" if before[6] != after[6] => {
            if let Some(fields) = after[6].as_str() {
                crate::media::snapshot::references(fields, names);
            }
        }
        "templates" if before[5] != after[5] => {
            let config = notetype::template::Config::decode(bytes(5)?.as_slice())
                .map_err(|_| InvalidQuery)?;
            crate::media::snapshot::template_references(&config, names);
        }
        "notetypes" if before[4] != after[4] => {
            let config =
                notetype::Config::decode(bytes(4)?.as_slice()).map_err(|_| InvalidQuery)?;
            imports.visit(&config.css, |name| {
                names.insert(name.to_owned());
            });
        }
        _ => {}
    }
    Ok(())
}
