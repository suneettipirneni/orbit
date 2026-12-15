//! One sync stream per collection. The backend owns the SQLite connection
//! and serializes these commands with scheduler operations.
//!
//! Each device has a local copy of the collection (a replica). A transaction
//! is a set of database changes that succeed or fail together. COMMIT is
//! the point where those changes become durable. A grade uses two separate
//! transactions so the user can close the app before the network returns.
//! The outbox is the queue of local edits waiting for a server decision.
//!
//! ```text
//! AnswerCard -> capture changed rows -> seal -> outbox  [COMMIT]
//!                                                 |
//! owner reads pending <---------------------------+
//!          |
//!          +--> relay orders operations and returns verdicts
//!                         |
//! apply <- authenticate <-+
//!   +-> confirmed versions, visible rows or retained conflict
//!   +-> outbox retirement, received ID and cursor        [COMMIT]
//! ```
//!
//! On restart the persisted cursor tells us what to pull. Outbox rows tell
//! us what to resend. Reinstall the temporary triggers and key before
//! allowing any new writes. Keep these responsibilities here so iOS and
//! desktop cannot accidentally use different commit boundaries.

mod apply;
mod bulk;
mod conflicts;
mod deck_overlay;
mod decks;
pub(crate) mod edit_commands;
mod fragments;
pub(crate) mod grade_commands;
mod group;
mod journal;
mod large_reviews;
mod library;
mod local_changes;
mod merge;
mod packet;
mod preparation;
mod reconcile;
mod review;
mod review_cache;
mod review_contribution;
mod review_decks;
mod review_packet;
mod review_receipts;
mod review_time;
mod rows;
mod sets;
mod settings;
mod tags;
mod tombstones;
mod versions;

use crate::Backend;
use apply::apply;
use journal::{capture, pending};
use packet::Packet;
pub(crate) use preparation::Preparation;
use ring::digest;
use rows::TABLES;
use rusqlite::{Connection, Error::InvalidQuery, Result};
use serde::Deserialize;
use serde_json::{json, Value};

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
enum Request {
    Enable {
        key: String,
        #[serde(default, rename = "observeLocal")]
        observe_local: bool,
        #[serde(default)]
        seed: Vec<sets::SavedSet>,
    },
    StudySets {
        id: Option<String>,
        #[serde(default)]
        refs: bool,
    },
    ImportStudySets {
        source: String,
        sets: Vec<sets::SavedSet>,
    },
    EditStudySet {
        edit: sets::Edit,
    },
    Pending {
        limit: Option<usize>,
        after: Option<String>,
    },
    AnswerTime {
        now: i64,
    },
    EditReceipt {
        edit: edit_commands::Ticket,
    },
    GradeCommand {
        #[serde(rename = "commandId")]
        command_id: String,
    },
    ReviewReceipt {
        entry: review_receipts::Rating,
    },
    ReviewLog {
        entries: Vec<review_receipts::Rating>,
    },
    TakeLocalChanges,
    LibraryItems,
    Status,
    MediaJobCount,
    MediaJobs {
        #[serde(default)]
        review: Vec<String>,
    },
    FinishMediaJobs {
        ids: Vec<String>,
    },
    Conflicts,
    InspectConflicts {
        before: Option<i64>,
        #[serde(rename = "cardId")]
        card_id: Option<i64>,
    },
    ResolveConflict {
        id: String,
        version: String,
        choice: conflicts::Choice,
    },
    ApplyGroup {
        entries: Vec<group::Entry>,
    },
    BeginApply {
        cursor: i64,
        packet: Packet,
        verdict: Option<versions::Verdict>,
    },
    ContinueApply {
        cursor: i64,
        id: String,
    },
    Apply {
        cursor: i64,
        packet: Packet,
        verdict: Option<versions::Verdict>,
    },
}

// Store a key fingerprint on disk. The key itself and capture triggers are
// connection-local and must be installed again after each open.
fn enable(db: &Connection, secret: &str, seed: &[sets::SavedSet]) -> Result<Value> {
    let key = hex::decode(secret).map_err(|_| InvalidQuery)?;
    if key.len() != 32 || db.query_row("SELECT ver FROM col", [], |r| r.get::<_, i64>(0))? != 18 {
        return Err(InvalidQuery);
    }
    let identity = hex::encode(digest::digest(&digest::SHA256, &key));
    let tx = db.unchecked_transaction()?;
    tx.execute_batch("
        CREATE TABLE IF NOT EXISTS orbit_stream(singleton INTEGER PRIMARY KEY CHECK(singleton=1), identity TEXT NOT NULL, cursor INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS orbit_outbox(seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT UNIQUE NOT NULL, body TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS orbit_media_jobs(seq INTEGER PRIMARY KEY,id TEXT UNIQUE NOT NULL,name TEXT NOT NULL,hash TEXT NOT NULL,size INTEGER NOT NULL,pack TEXT NOT NULL,offset INTEGER NOT NULL);
        CREATE INDEX IF NOT EXISTS orbit_media_by_pack ON orbit_media_jobs(pack);
        CREATE TEMP TABLE IF NOT EXISTS orbit_saved_media(name TEXT PRIMARY KEY,stamp TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS orbit_media_by_name ON orbit_media_jobs(name,seq);
        CREATE TABLE IF NOT EXISTS orbit_fragments(id TEXT,part INTEGER,total INTEGER NOT NULL,body TEXT NOT NULL,PRIMARY KEY(id,part)) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS orbit_versions(resource TEXT PRIMARY KEY,op TEXT NOT NULL) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS orbit_proposals(seq INTEGER PRIMARY KEY,resource TEXT NOT NULL,op TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS orbit_parent ON orbit_proposals(resource,seq);
        CREATE INDEX IF NOT EXISTS orbit_by_op ON orbit_proposals(op);
        CREATE TABLE IF NOT EXISTS orbit_shadow(kind TEXT,k TEXT,confirmed TEXT NOT NULL, pending INTEGER NOT NULL, PRIMARY KEY(kind,k)) WITHOUT ROWID;
        CREATE INDEX IF NOT EXISTS orbit_confirmed_reviews ON orbit_shadow(json_extract(confirmed,'$[1]'))
            WHERE kind='revlog' AND confirmed!='null';
        CREATE INDEX IF NOT EXISTS orbit_tag_shadow ON orbit_shadow(k COLLATE unicase) WHERE kind='tags';
        CREATE TABLE IF NOT EXISTS orbit_conflicts(cursor INTEGER PRIMARY KEY,id TEXT NOT NULL,body TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS orbit_resolutions(id TEXT PRIMARY KEY, choice TEXT NOT NULL, version TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS orbit_review_heads(cid INTEGER PRIMARY KEY, id TEXT NOT NULL, body TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS orbit_decisions(id TEXT PRIMARY KEY, body TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS orbit_received(id TEXT PRIMARY KEY,cursor INTEGER NOT NULL) WITHOUT ROWID;
        CREATE TEMP TABLE IF NOT EXISTS orbit_local(enabled INTEGER,secret BLOB);
        CREATE TEMP TABLE IF NOT EXISTS orbit_touched(kind TEXT,k TEXT,prior TEXT,PRIMARY KEY(kind,k));")?;
    local_changes::install(&tx)?;
    review_time::install(&tx)?;
    grade_commands::install(&tx)?;
    edit_commands::install(&tx)?;
    sets::install(&tx)?;
    if !seed.is_empty() {
        if tx.query_row("SELECT EXISTS(SELECT 1 FROM orbit_stream)", [], |row| {
            row.get::<_, bool>(0)
        })? {
            return Err(InvalidQuery);
        }
        sets::seed(&tx, seed)?;
    }
    tx.execute(
        "INSERT OR IGNORE INTO orbit_stream VALUES(1,?1,0)",
        [&identity],
    )?;
    if tx.query_row("SELECT identity FROM orbit_stream", [], |r| {
        r.get::<_, String>(0)
    })? != identity
    {
        return Err(InvalidQuery);
    }
    tx.execute("DELETE FROM orbit_local", [])?;
    tx.execute("INSERT INTO orbit_local VALUES(1,?1)", [key])?;
    crate::queue_time::Queue::Collection.install(&tx)?;
    crate::queue_time::Queue::SavedFiles.install(&tx)?;
    crate::checkpoint::Stream::Collection.install(&tx)?;
    large_reviews::install(&tx)?;
    conflicts::install(&tx)?;
    conflicts::install_receipts(&tx)?;
    for table in TABLES {
        table.install(&tx)?
    }
    // The paired owner writes several indexes per grade and per echo.
    // Spread automatic checkpoints over about 12 MiB at Anki's 4 KiB
    // page size. Leave commit durability and custom host settings intact.
    if tx.pragma_query_value(None, "wal_autocheckpoint", |r| r.get::<_, i64>(0))? == 1000 {
        tx.pragma_update_and_check(None, "wal_autocheckpoint", 3072, |_| Ok(()))?;
    }
    tx.commit()?;
    status(db)
}

fn status(db: &Connection) -> Result<Value> {
    db.query_row(
        "SELECT cursor, (SELECT count(*) FROM orbit_outbox),
         (SELECT count(*) FROM orbit_open_conflicts) FROM orbit_stream",
        [],
        |r| {
            Ok(json!({
                "cursor":r.get::<_,i64>(0)?,
                "pending":r.get::<_,i64>(1)?,
                "conflicts":r.get::<_,i64>(2)?
            }))
        },
    )
}

// The ordinary bridge decodes protobuf JSON by method name. Keep its
// conversion rules for identified writes too, including 64-bit IDs and
// scheduler states that cannot be represented by a JavaScript number.
fn command_input<T: prost::Message + Default>(
    method: &str,
    fields: Value,
) -> std::result::Result<T, String> {
    use prost::Message;
    let descriptor = crate::RPCS
        .get(method)
        .ok_or("Unknown command.")?
        .descriptor
        .input();
    let message = prost_reflect::DynamicMessage::deserialize(descriptor, fields)
        .map_err(|e| e.to_string())?;
    T::decode(message.encode_to_vec().as_slice()).map_err(|e| e.to_string())
}

pub fn invoke(backend: &Backend, input: &str) -> Result<String, String> {
    let req: Request = serde_json::from_str(input).map_err(|e| e.to_string())?;
    let hook: Option<fn(&Connection) -> Result<()>> = match req {
        Request::Enable {
            observe_local: true,
            ..
        } => Some(journal::capture_observed),
        Request::Enable { .. } => Some(capture),
        _ => None,
    };
    let may_refresh = matches!(
        req,
        Request::Apply { .. }
            | Request::ApplyGroup { .. }
            | Request::BeginApply { .. }
            | Request::ContinueApply { .. }
            | Request::ResolveConflict { .. }
    );
    backend
        .orbit_access(hook, may_refresh, |db| {
            let result = match req {
                Request::Enable { key, seed, .. } => backend
                    .preparation
                    .cancel(db)
                    .and_then(|()| enable(db, &key, &seed))
                    .map(|s| (s, false)),
                Request::Pending { limit, after } => {
                    pending(db, limit.unwrap_or(64), after.as_deref()).map(|s| (s, false))
                }
                Request::AnswerTime { now } => grade_commands::prepare(db, now).map(|s| (s, false)),
                Request::EditReceipt { edit } => edit.status(db).map(|s| (s, false)),
                Request::GradeCommand { command_id } => grade_commands::lookup(db, &command_id)
                    .map(|entry| (json!({ "entry": entry }), false)),
                Request::ReviewReceipt { entry } => {
                    review_receipts::receipt(db, entry).map(|s| (s, false))
                }
                Request::ReviewLog { entries } => {
                    review_receipts::resolve(db, entries).map(|s| (s, false))
                }
                Request::MediaJobCount => {
                    db.query_row("SELECT count(*) FROM orbit_media_jobs", [], |row| {
                        Ok((json!({"pending":row.get::<_, i64>(0)?}), false))
                    })
                }
                Request::MediaJobs { review } => {
                    crate::media::jobs::pending(db, review).map(|s| (s, false))
                }
                Request::FinishMediaJobs { ids } => {
                    crate::media::jobs::finish(db, ids).map(|s| (s, false))
                }
                Request::StudySets { id, refs } => {
                    sets::list(db, id.as_deref(), refs).map(|s| (s, false))
                }
                Request::EditStudySet { edit } => sets::edit(db, edit).map(|s| (s, false)),
                Request::ImportStudySets { source, sets } => {
                    sets::import(db, &source, &sets).map(|s| (s, false))
                }
                Request::TakeLocalChanges => local_changes::take(db).map(|s| (s, false)),
                Request::LibraryItems => library::snapshot(db).map(|s| (s, false)),
                Request::Status => status(db).map(|s| (s, false)),
                Request::Conflicts => conflicts::raw(db).map(|s| (s, false)),
                Request::InspectConflicts { before, card_id } => {
                    conflicts::page(db, before, card_id).map(|s| (s, false))
                }
                Request::ResolveConflict {
                    id,
                    version,
                    choice,
                } => conflicts::resolve(db, &id, &version, choice),
                Request::ApplyGroup { entries } => backend
                    .preparation
                    .cancel(db)
                    .and_then(|()| group::apply(db, entries)),
                Request::BeginApply {
                    cursor,
                    packet,
                    verdict,
                } => backend
                    .preparation
                    .cancel(db)
                    .and_then(|()| apply(db, cursor, packet, verdict, Some(&backend.preparation))),
                Request::ContinueApply { cursor, id } => {
                    backend.preparation.resume(db, cursor, &id)
                }
                Request::Apply {
                    cursor,
                    packet,
                    verdict,
                } => backend
                    .preparation
                    .cancel(db)
                    .and_then(|()| apply(db, cursor, packet, verdict, None)),
            };
            result.map_err(|e| format!("Orbit Sync: {e}"))
        })
        .map(|s| s.to_string())
}
