//! A saved edit can outlive both the process and its outbox row.
//!
//! ```text
//! editor          save "Botany" under ticket T, based on "Plants"
//! owner           write "Botany" + seal change + record T -> commit
//! IPC             reply lost
//! peer            rename "Botany" to "Biology"
//! reopened owner  T already succeeded -> leave "Biology" alone
//! ```
//!
//! The ticket identifies one press of Save. Its fingerprint binds it to
//! the original draft, including the version the editor started from.
//! Comparing the current fields to the draft would fail after a peer edit.
//! Storing the draft itself would retain every previous version of a note.
//! This local table needs only a digest and the result returned by the host.

use super::command_receipts::{Kind, Store};

use super::command_input;
use crate::Backend;
use anki::backend::orbit::Command;
use rusqlite::{params, Connection, Error::InvalidQuery, OptionalExtension, Result};
use serde::Deserialize;
use serde_json::{json, Value};

pub(super) fn install(db: &Connection) -> Result<()> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS orbit_edit_commands(
            ticket TEXT PRIMARY KEY, kind TEXT NOT NULL, fingerprint BLOB NOT NULL, path TEXT
        ) WITHOUT ROWID;",
    )
}

#[derive(Deserialize)]
pub(super) struct Ticket {
    id: String,
    kind: String,
    fingerprint: String,
}

impl Ticket {
    fn lookup(&self, db: &Connection, store: &Store) -> Result<Option<Value>> {
        if !matches!(self.kind.as_str(), "note" | "deck")
            || self.id.len() != 32
            || self.fingerprint.len() != 64
            || !self
                .id
                .bytes()
                .chain(self.fingerprint.bytes())
                .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
        {
            return Err(InvalidQuery);
        }
        if !store.exists(db)? {
            return Ok(None);
        }
        db.prepare_cached(&format!(
            "SELECT kind,lower(hex(fingerprint)),path FROM {} WHERE ticket=?",
            store.table()
        ))?
        .query_row([&self.id], |row| {
            // Reusing an ID for different content is a caller error.
            // Never acknowledge it as saved or fall through to a write.
            if row.get::<_, String>(0)? != self.kind || row.get::<_, String>(1)? != self.fingerprint
            {
                return Err(InvalidQuery);
            }
            Ok(json!({"saved":true, "path":row.get::<_,Option<String>>(2)?}))
        })
        .optional()
    }

    pub(super) fn status(&self, db: &Connection) -> Result<Value> {
        let store = Store::open(db, Kind::Edit)?;
        let mut result = self
            .lookup(db, &store)?
            .unwrap_or_else(|| json!({"saved":false}));
        result["paired"] = store.paired.into();
        result["sessionReceipts"] = (!store.paired).into();
        Ok(result)
    }

    fn record(&self, db: &Connection, deck: Option<i64>) -> Result<Value> {
        // Anki may normalize a name while saving. Preserve the exact
        // resulting path for the original response, even after a move.
        let path: Option<String> = deck
            .map(|id| {
                db.query_row(
                    "SELECT replace(name,char(31),'::') FROM decks WHERE id=?",
                    [id],
                    |r| r.get(0),
                )
            })
            .transpose()?;
        let store = Store::open(db, Kind::Edit)?;
        store.prepare_insert(db)?;
        let inserted = db.execute(
            &format!("INSERT INTO {} VALUES(?1,?2,?3,?4)", store.table()),
            params![
                self.id,
                self.kind,
                hex::decode(&self.fingerprint).map_err(|_| InvalidQuery)?,
                path
            ],
        )?;
        // SQLite can finish an INSERT without inserting a row (for
        // example a trigger can ignore it). In either store, require
        // the receipt and the edited row to succeed together.
        if inserted != 1 {
            return Err(InvalidQuery);
        }
        Ok(json!({"saved":true,"path":path}))
    }
}

#[derive(Deserialize)]
struct Edit {
    edit: Ticket,
    input: Value,
}

// This bridge deliberately supports a single edited note or a single
// deck branch. Bulk operations and skipped undo entries have different
// transaction boundaries. Never acknowledge a subset of a batch.
pub(crate) fn apply(backend: &Backend, json: &str) -> std::result::Result<String, String> {
    let Edit { edit, input } = serde_json::from_str(json).map_err(|e| e.to_string())?;
    let (command, deck) = match edit.kind.as_str() {
        "note" => {
            let mut update: anki_proto::notes::UpdateNotesRequest =
                command_input("UpdateNotes", input)?;
            if update.skip_undo_entry || update.notes.len() != 1 {
                return Err("Expected one undoable note edit.".into());
            }
            (Command::Note(update.notes.remove(0)), None)
        }
        "deck" => {
            let rename: anki_proto::decks::RenameDeckRequest = command_input("RenameDeck", input)?;
            let id = rename.deck_id;
            (Command::Rename(rename), Some(id))
        }
        _ => return Err("Unknown edit command.".into()),
    };
    backend
        .orbit_command(
            command,
            |db| edit.lookup(db, &Store::open(db, Kind::Edit)?),
            |db, _| edit.record(db, deck),
        )
        .map(|result| result.to_string())
}
