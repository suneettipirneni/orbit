//! Typed commands for a serialized collection owner (Node or Expo). A
//! caller can supply values, never a SQL statement, backend method name
//! or arbitrary protobuf. The owner runs one entire command before it
//! accepts the next local action or remote change.
mod browser;
mod editor;
mod effects;
mod history;
pub(crate) mod profile;
mod shelf;
mod static_faces;
pub(crate) use shelf::{configure, Storage};

pub(crate) fn undo(db: &Backend, step: usize) {
    if let Some(store) = db
        .storage
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_mut()
    {
        store.history.undo(step)
    }
}
mod receipts;
mod review;
use review::identifier;
pub(crate) use review::Reviewer;

use crate::{backend_error, error, invoke_json, Backend, Result};
pub(crate) use browser::Searches;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
enum Request {
    Search {
        text: String,
        scope: String,
        deck: Option<String>,
    },
    OpenSearch {
        text: String,
        scope: String,
        deck: Option<String>,
    },
    EndSearch {
        token: String,
    },
    Page {
        token: Option<String>,
        offset: usize,
        before: Option<String>,
        limit: usize,
    },
    Filter {
        field: String,
    },
    Detail {
        id: String,
    },
    Review {
        command: review::Command,
        paired: bool,
    },
    SubmitDeck {
        name: String,
        id: Option<String>,
        expected: Option<String>,
        ticket: Option<String>,
    },
    DeckSaved {
        name: String,
        id: String,
        expected: String,
        ticket: String,
    },
    SubmitNote {
        draft: editor::Draft,
        ticket: Option<String>,
    },
    NoteSaved {
        draft: editor::Draft,
        ticket: String,
    },
    Deletion {
        target: editor::Target,
        id: String,
        revision: Option<String>,
    },
    ScheduledCounts {
        today: i64,
        cutoff: i64,
    },
    StudyCards {
        ids: Option<Vec<String>>,
        refs: Option<Vec<shelf::Card>>,
    },
    StudySets {
        refs: bool,
    },
    StudySet {
        id: String,
    },
    EditMembership {
        edit: shelf::Edit,
    },
    LocalMembership {
        name: String,
    },
    RestoreSet {
        id: String,
        #[serde(rename = "deletedAt")]
        deleted_at: i64,
    },
    ChangeStudyCards {
        changes: Vec<shelf::Change>,
        incoming: bool,
    },
    UndoStudyChanges {
        step: usize,
    },
    History,
    ClearHistory,
    Timing,
    Library,
    Decks,
    SaveCover {
        id: String,
        cover: Value,
    },
    ReviewDays {
        boundaries: Vec<i64>,
    },
}

pub(crate) fn invoke(db: &Backend, input: &str) -> Result<String, String> {
    execute(db, serde_json::from_str(input).map_err(error)?).map(|value| value.to_string())
}

fn execute(db: &Backend, request: Request) -> Result<Value, String> {
    use Request::*;
    let value = match request {
        Search { text, scope, deck } => json!(db
            .search(text, scope, deck)?
            .iter()
            .map(i64::to_string)
            .collect::<Vec<_>>()),
        OpenSearch { text, scope, deck } => db.searches.open(db.search(text, scope, deck)?)?,
        EndSearch { token } => db.searches.end(&token)?,
        Page {
            token,
            offset,
            before,
            limit,
        } => db.page(token, offset, before, limit)?,
        Filter { field } => db.filters(&field)?,
        Detail { id } => db.detail(&id)?,
        Review { command, paired } => review::execute(db, command, paired)?,
        SubmitDeck {
            name,
            id,
            expected,
            ticket,
        } => db.submit_deck(name, id, expected, ticket)?,
        DeckSaved {
            name,
            id,
            expected,
            ticket,
        } => db.edit_saved(&editor::deck_ticket(ticket, &name, &id, &expected))?,
        SubmitNote { draft, ticket } => db.submit_note(draft, ticket)?,
        NoteSaved { draft, ticket } => db.edit_saved(&draft.ticket(ticket))?,
        Deletion {
            target,
            id,
            revision,
        } => db.delete_item(target, id, revision)?,
        Decks => db.decks()?,
        SaveCover { id, cover } => {
            use base64::{engine::general_purpose::STANDARD, Engine};
            db.command("GetDeck", json!({"did":id}))?;
            let mut items = db.command("OrbitSync", json!({"action":"libraryItems"}))?;
            let covers = items["orbitDeckCovers"]
                .as_object_mut()
                .ok_or_else(|| error("Missing deck covers."))?;
            if cover.is_null() {
                covers.remove(&id);
            } else {
                let art = crate::sync::library::item("orbitDeckCovers", &id, &cover)
                    .ok_or_else(|| error("Invalid cover."))?;
                covers.insert(id, art);
            }
            let bytes = serde_json::to_vec(covers).map_err(error)?;
            db.command(
                "SetConfigJson",
                json!({"key":"orbitDeckCovers","valueJson":STANDARD.encode(bytes),"undoable":true}),
            )?
        }
        Library => db.command("OrbitSync", json!({"action":"libraryItems"}))?,
        ReviewDays { boundaries } => db.command(
            "OrbitSync",
            json!({"action":"reviewDays","boundaries":boundaries}),
        )?,
        StudyCards { ids, refs } => db.command(
            "OrbitSync",
            json!({"action":"studyCards","ids":ids,"refs":refs}),
        )?["cards"]
            .take(),
        ChangeStudyCards { changes, incoming } => shelf::change(db, changes, incoming)?,
        UndoStudyChanges { step } => {
            let status = db.command("GetUndoStatus", json!({}))?;
            if status["lastStep"] != step || status["undo"] != "Apply study set" {
                return Err(error("A newer collection change is available."));
            }
            db.command("Undo", json!({}))?
        }
        req @ (StudySets { .. }
        | StudySet { .. }
        | LocalMembership { .. }
        | EditMembership { .. }
        | RestoreSet { .. }
        | History
        | ClearHistory) => shelf::execute(db, req)?,
        Timing => {
            let timing = db.command("SchedTimingToday", json!({}))?;
            let cutoff = text(&timing["nextDayAt"])?.parse::<i64>().map_err(error)?;
            json!({"today":timing["daysElapsed"],"cutoff":cutoff})
        }
        ScheduledCounts { today, cutoff } => json!(db.select(
            "SELECT day, count(*) FROM (
            SELECT queue, CASE WHEN due > 1000000000 THEN CAST((due - ?) / 86400 AS INTEGER)
              ELSE due - ? END AS day FROM (
                SELECT queue, CASE WHEN odid != 0 THEN odue ELSE due END AS due
                FROM cards WHERE type != 0 AND queue != -1
              )
            ) WHERE day BETWEEN 0 AND 6 AND (day > 0 OR queue NOT IN (-2,-3)) GROUP BY day",
            json!([cutoff, today])
        )?),
    };
    Ok(value)
}

fn text(value: &Value) -> Result<&str, String> {
    value
        .as_str()
        .ok_or_else(|| error("Unexpected collection response."))
}

impl Backend {
    fn decks(&self) -> Result<Value, String> {
        Ok(
            self.command("DeckTree", json!({"now":chrono::Utc::now().timestamp()}))?["children"]
                .take(),
        )
    }

    fn command(&self, method: &'static str, input: Value) -> Result<Value, String> {
        let result = invoke_json(self, method, &input.to_string())?;
        serde_json::from_str(&result).map_err(error)
    }

    // Keep 64-bit IDs inside Rust until converted to decimal strings. Anki's
    // database proxy also requires SELECT at the start to preserve undo.
    fn select(&self, sql: &'static str, args: Value) -> Result<Vec<Value>, String> {
        let query = json!({"kind":"query","sql":sql,"args":args,"first_row_only":false});
        let bytes = self
            .run_db_command_bytes(query.to_string().as_bytes())
            .map_err(backend_error)?;
        serde_json::from_slice(&bytes).map_err(error)
    }
}

// After a remote change, only surviving review steps can still be undone.
// Inspect the undo stack after releasing Anki's collection lock.
pub(crate) fn prune_history(db: &Backend) {
    let mut guard = db.storage.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(store) = guard.as_mut() {
        if !store.history.inverses.is_empty() {
            let retained = db.orbit_review_steps().unwrap_or_default();
            store
                .history
                .inverses
                .retain(|step, _| retained.contains(step));
        }
    }
}
