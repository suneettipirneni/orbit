//! There are three ways these rows can arrive here. Seed creates the
//! baseline both devices start from. Import brings an existing device's
//! private sets into an already shared collection. Edit records a new user
//! action. Only the latter two need outbound changes. Replaying the baseline
//! as new edits would send the same starting collection back to its source.
//!
//! Imagine that "Plants" was in the Mac collection when the user paired
//! a phone. The phone also has a private list called "Exam" from an older
//! version of Orbit. The user then adds a card to Exam while offline.
//!
//!   action                              what the relay needs
//!   seed Plants in the starting copy    nothing, both copies have it
//!   import Exam from this phone         one creation with its members
//!   add another card to Exam            one membership change
//!   restart after a crash               retry existing IDs, no new Exam
//!
//! A membership is a reference to a card. Removing that reference
//! from Exam leaves the underlying card and its review history alone.

use super::{read::titles, valid_card, valid_id, valid_title, Card};
use rusqlite::{params, Connection, Error::InvalidQuery, Result};
use serde::Deserialize;
use serde_json::{json, Value};

#[derive(Deserialize)]
pub(in crate::sync) struct SavedSet {
    id: String,
    name: String,
    refs: Vec<Card>,
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
pub(in crate::sync) enum Edit {
    Create {
        set: SavedSet,
    },
    Rename {
        id: String,
        name: String,
    },
    Delete {
        id: String,
    },
    Restore {
        id: String,
        #[serde(rename = "deletedAt")]
        deleted_at: i64,
    },
    Add {
        id: String,
        refs: Vec<Card>,
    },
    Remove {
        id: String,
        refs: Vec<Card>,
    },
}

fn members(db: &Connection, id: &str, cards: &[Card], add: bool) -> Result<()> {
    let mut stmt = db.prepare_cached(if add {
        "INSERT OR IGNORE INTO orbit_set_cards VALUES(?1,?2,?3,1)"
    } else {
        "DELETE FROM orbit_set_cards WHERE set_id=?1 AND guid=?2 AND ord=?3"
    })?;
    for card in cards {
        if !valid_card(&card.note_guid, card.card_ord.into()) {
            return Err(InvalidQuery);
        }
        stmt.execute(params![id, card.note_guid, card.card_ord])?;
    }
    Ok(())
}

fn insert(db: &Connection, set: &SavedSet) -> Result<()> {
    if !valid_id(&set.id) || !valid_title(&set.name) {
        return Err(InvalidQuery);
    }
    db.execute(
        "INSERT INTO orbit_sets VALUES(?1,?2,0)",
        params![set.id, set.name],
    )?;
    members(db, &set.id, &set.refs, true)
}

// Only used for a new, unlinked snapshot before capture triggers exist.
pub(in crate::sync) fn seed(db: &Connection, sets: &[SavedSet]) -> Result<()> {
    for set in sets {
        insert(db, set)?;
    }
    Ok(())
}

// The sidecar can be removed or unreadable after a successful migration.
// Check the receipt before asking the host to decode that file again.
// The INSERT below remains the final authority if two attempts overlap.
pub(in crate::sync) fn imported(db: &Connection, source: &str) -> Result<bool> {
    if !matches!(source, "desktop" | "ios") {
        return Err(InvalidQuery);
    }
    db.query_row(
        "SELECT EXISTS(SELECT 1 FROM orbit_set_imports WHERE source=?1)",
        [source],
        |row| row.get(0),
    )
}

// On upgrade each device may have private sidecar sets. The migration
// receipt, assignments and pending ciphertext share the same commit.
pub(in crate::sync) fn import(
    db: &Connection,
    source: &str,
    sets: &[SavedSet],
    capture: Option<fn(&Connection) -> Result<()>>,
) -> Result<Value> {
    // An import can succeed on a retry while the uploader is asleep.
    // Use the same hook as an ordinary edit so only committed membership
    // changes wake that uploader, even when a read triggered the retry.
    let capture = capture.ok_or(InvalidQuery)?;
    if !matches!(source, "desktop" | "ios") {
        return Err(InvalidQuery);
    }
    let tx = db.unchecked_transaction()?;
    super::require_capture(&tx)?;
    // This marker answers "did we already copy the old private list?"
    // A crash after the marker but before queuing the sets could leave
    // them permanently invisible to the Mac. Keep both in this transaction
    // so the next launch sees either the entire import or no marker.
    let first = tx.execute(
        "INSERT OR IGNORE INTO orbit_set_imports VALUES(?1)",
        [source],
    )? == 1;
    if first {
        for set in sets {
            insert(&tx, set)?;
            capture(&tx)?;
        }
    }
    tx.commit()?;
    Ok(json!({"imported":first}))
}

pub(in crate::sync) fn edit(
    db: &Connection,
    edit: Edit,
    capture: Option<fn(&Connection) -> Result<()>>,
) -> Result<Value> {
    // The desktop owner observes committed keys. A phone only needs
    // the encrypted packet. Both must roll back with this edit.
    let capture = capture.ok_or(InvalidQuery)?;
    let tx = db.unchecked_transaction()?;
    write(&tx, edit)?;
    capture(&tx)?;
    tx.commit()?;
    Ok(json!({}))
}

// A standalone edit opens its own transaction above. A named study
// patch already has one open in the scheduler. Share all validation
// and SQL here while leaving capture and commit to the caller.
pub(super) fn write(db: &Connection, edit: Edit) -> Result<()> {
    if db.is_autocommit() {
        return Err(InvalidQuery);
    }
    super::require_capture(db)?;
    let all = titles(db)?;
    let active = |id: &str| {
        if all.iter().any(|(k, _, t)| k == id && *t == 0) {
            Ok(())
        } else {
            Err(InvalidQuery)
        }
    };
    // We can catch a duplicate title on this device immediately. Two
    // offline devices can still choose the same name for different sets.
    // read::titles adds a display suffix in that case. Stable IDs keep
    // the two lists separate even when the titles happen to match.
    let unique = |id: &str, name: &str| {
        let folded = name.to_lowercase();
        if !valid_title(name)
            || folded == "unsuspended today"
            || all
                .iter()
                .any(|(k, n, t)| k != id && *t == 0 && n.to_lowercase() == folded)
        {
            return Err(InvalidQuery);
        }
        Ok(())
    };
    match edit {
        Edit::Create { set } => {
            unique(&set.id, &set.name)?;
            insert(db, &set)?;
        }
        Edit::Rename { id, name } => {
            active(&id)?;
            unique(&id, &name)?;
            db.execute(
                "UPDATE orbit_sets SET name=?1 WHERE id=?2 AND name IS NOT ?1",
                params![name, id],
            )?;
        }
        Edit::Delete { id } => {
            active(&id)?;
            db.execute("UPDATE orbit_sets SET deleted_at=CAST(unixepoch('subsec')*1000 AS INTEGER) WHERE id=?1",[id])?;
        }
        Edit::Restore { id, deleted_at } => {
            // The restore button refers to one specific deletion.
            // If a peer restored the set and deleted it again while the
            // dialog was open, the old button must not undo that new
            // deletion. Compare the saved value, never the local clock.
            if deleted_at <= 0 || !all.iter().any(|(k, _, t)| *k == id && *t == deleted_at) {
                return Err(InvalidQuery);
            }
            db.execute("UPDATE orbit_sets SET deleted_at=0 WHERE id=?1", [id])?;
        }
        Edit::Add { id, refs } => {
            active(&id)?;
            members(db, &id, &refs, true)?;
        }
        Edit::Remove { id, refs } => {
            active(&id)?;
            members(db, &id, &refs, false)?;
        }
    }
    Ok(())
}
