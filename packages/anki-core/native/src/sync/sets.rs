//! Portable membership lives beside the outbox only on paired profiles.
//! Keep scheduling, local history and the synthetic recent list independent.
//!
//! A saved set refers to existing cards. Changing membership should never
//! copy a card, reset its schedule, or delete it from its home deck.
//!
//! ```text
//! set ID -> membership (note GUID, card ordinal) -> local card
//! ```
//!
//! The GUID identifies the note across imports and the ordinal selects a
//! card generated from it. Resolve local row numbers only when reading.

mod cards;
mod edits;
mod patch;
mod read;
mod rows;

pub(super) use cards::cards;
pub(super) use edits::{edit, import, imported, seed, Edit, SavedSet};
pub(crate) use patch::apply_study_patch;
pub(super) use read::list;
pub(super) use rows::{merge, validate};

use rusqlite::{Connection, Result};
use serde::{Deserialize, Serialize};

#[derive(Deserialize, Serialize, PartialEq, Eq, Hash)]
#[serde(deny_unknown_fields)]
pub(super) struct Card {
    note_guid: String,
    card_ord: u32,
}

pub(super) fn install(db: &Connection) -> Result<()> {
    db.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS orbit_sets(
            id TEXT PRIMARY KEY, name TEXT NOT NULL, deleted_at INTEGER NOT NULL
        ) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS orbit_set_cards(
            set_id TEXT, guid TEXT, ord INTEGER, included INTEGER NOT NULL CHECK(included=1),
            PRIMARY KEY(set_id,guid,ord)
        ) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS orbit_set_imports(
            source TEXT PRIMARY KEY
        ) WITHOUT ROWID;",
    )
}

// A previously paired database may be opened without reinstalling its
// connection-local triggers. Refuse to record an edit without its queue.
fn require_capture(db: &Connection) -> Result<()> {
    db.query_row("SELECT 1 FROM temp.orbit_local WHERE enabled=1", [], |_| {
        Ok(())
    })
}

fn valid_id(id: &str) -> bool {
    id.len() == 36
        && id.bytes().enumerate().all(|(i, b)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                b == b'-'
            } else {
                b.is_ascii_hexdigit()
            }
        })
}

fn valid_title(title: &str) -> bool {
    !title.trim().is_empty() && title.trim() == title && title.encode_utf16().count() <= 180
}

fn valid_card(guid: &str, ord: u64) -> bool {
    !guid.trim().is_empty() && ord <= u16::MAX as u64
}
