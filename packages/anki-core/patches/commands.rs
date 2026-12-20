//! Installed in Anki's backend so lookup and save share one collection lock.
//! Keep all three commands on their normal scheduler, note and deck paths.
//!
//! ```text
//! lock -> lookup -> found ----------------------------> unlock
//!                -> absent -> begin -> apply -> capture -> receipt
//!                                            failure |        |
//!                                         roll back <-+   commit -> unlock
//! ```
//!
//! Never open an outer SQLite transaction here. The scheduler finalizes
//! its undo stack when the inner savepoint succeeds. A receipt failure
//! must reach that savepoint before Anki publishes the undo step.

use super::Backend;
use crate::prelude::*;
use rusqlite::Connection;
use serde_json::Value;

pub enum Command {
    Grade(anki_proto::scheduler::CardAnswer),
    Note(anki_proto::notes::Note),
    Rename(anki_proto::decks::RenameDeckRequest),
}

impl Command {
    fn operation(&self) -> Op {
        match self {
            Self::Grade(_) => Op::AnswerCard,
            Self::Note(_) => Op::UpdateNote,
            Self::Rename(_) => Op::RenameDeck,
        }
    }

    fn apply(self, col: &mut Collection) -> Result<()> {
        match self {
            Self::Grade(answer) => col.answer_card_inner(&mut answer.into()),
            Self::Note(note) => col.update_note_inner(&mut note.into()),
            Self::Rename(rename) => {
                col.orbit_rename_deck_inner(rename.deck_id.into(), &rename.new_name)
            }
        }
    }
}

impl Backend {
    pub fn orbit_command(
        &self,
        command: Command,
        lookup: impl FnOnce(&Connection) -> rusqlite::Result<Option<Value>>,
        save: impl FnOnce(&Connection, usize) -> rusqlite::Result<Value>,
    ) -> std::result::Result<Value, String> {
        self.with_col(|col| {
            // Lookup also checks the storage mode under this lock. A
            // replica missing its capture hook must never receive a
            // temporary receipt in place of an encrypted operation.
            if col.state.orbit_capture.is_some()
                != col.storage.db.table_exists(Some("temp"), "orbit_local")?
            {
                return Err(rusqlite::Error::InvalidQuery.into());
            }
            if let Some(result) = lookup(&col.storage.db)? {
                return Ok(result);
            }
            let mut result = Value::Null;
            col.orbit_transact(
                Some(command.operation()),
                |col| command.apply(col),
                |db, step| {
                    result = save(db, step)?;
                    Ok(())
                },
            )?;
            Ok(result)
        })
        .map_err(|e| e.to_string())
    }
}
