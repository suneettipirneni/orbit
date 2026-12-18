//! Decide how a decoded command enters Anki's serialized collection.
//! Only opening a paired profile installs capture. A replay or conflict
//! resolution may also require the scheduler to discard cached state.
//!
//!    request -> choose hook and refresh policy -> backend.orbit_access
//!                                                        |
//!    JSON reply <- result + scheduler refresh decision <-+
//!
//! The boolean returned with each result says whether the local view may
//! need refreshing. Keep domain work in the modules called by the match.

use super::{
    apply::apply, conflicts, grade_commands, group, journal, library, local_changes, outbox,
    replica, request::Request, review_receipts, sets,
};
use crate::Backend;
use rusqlite::{Connection, Result};
use serde_json::{json, Value};
use std::sync::atomic::Ordering;

// The ordinary bridge decodes protobuf JSON by method name. Keep its
// conversion rules for identified writes too, including 64-bit IDs and
// scheduler states that cannot be represented by a JavaScript number.
pub(super) fn command_input<T: prost::Message + Default>(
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
    let mut req: Request = serde_json::from_str(input).map_err(|e| e.to_string())?;
    let hook: Option<fn(&Connection) -> Result<()>> = match req {
        Request::Enable {
            observe_local: true,
            ..
        } => Some(journal::capture_observed),
        Request::Enable { .. } => Some(journal::capture),
        _ => None,
    };
    // The owner supplies the current presentation at commit time, including
    // when a delayed decoder resumes after the student moved to a new card.
    let (may_refresh, watch) = match &mut req {
        Request::Apply { watch, .. }
        | Request::ApplyGroup { watch, .. }
        | Request::BeginApply { watch, .. }
        | Request::ContinueApply { watch, .. }
        | Request::ResolveConflict { watch, .. } => (true, watch.take()),
        _ => (false, None),
    };
    // Acquire the presentation before the collection, in the same order as
    // grading. Read-only commands from a review never re-enter this lock.
    let mut reviewer = if may_refresh {
        Some(backend.reviewer.lock().map_err(|_| "Review unavailable")?)
    } else {
        None
    };
    let result = backend.orbit_access(hook, may_refresh, |db, capture| {
        let result = match req {
            Request::InspectReplica => replica::inspect(db).map(|state| (json!(state), false)),
            Request::BeginRecovery => return super::recovery::begin(db).map(|s| (s, false)),
            Request::RecoveryPending => super::recovery::pending(db).map(|s| (s, false)),
            Request::FinishRecovery => {
                return super::recovery::finish(db)
                    .map(|s| (s, false))
                    .map_err(|e| format!("Recovered collection failed verification: {e}"));
            }
            Request::HasPending => {
                outbox::has_pending(db).map(|pending| (json!({"pending":pending}), false))
            }
            Request::StudySetImportStatus { source } => {
                sets::imported(db, &source).map(|imported| (json!({"imported":imported}), false))
            }
            Request::Enable { key, seed, .. } => backend
                .preparation
                .cancel(db)
                .and_then(|()| replica::enable(db, &key, &seed))
                .map(|s| (s, false)),
            Request::Pending {
                limit,
                after,
                watch_outbox,
            } => {
                outbox::pending(db, limit.unwrap_or(64), after.as_deref()).map(|page| {
                    // Arm under the collection lock so a write between the
                    // empty read and the long poll cannot be missed. An
                    // empty suffix says nothing about the whole queue.
                    if watch_outbox {
                        let idle = after.is_none()
                            && page["packets"].as_array().is_some_and(Vec::is_empty);
                        backend.polling.store(idle, Ordering::Relaxed);
                    }
                    (page, false)
                })
            }
            Request::UploadStatus { operation_id } => {
                outbox::upload_status(db, &operation_id).map(|s| (s, false))
            }
            Request::AnswerTime { now } => grade_commands::prepare(db, now).map(|s| (s, false)),
            Request::EditReceipt { edit } => edit.status(db).map(|s| (s, false)),
            Request::GradeCommand { command_id } => grade_commands::lookup(db, &command_id)
                .map(|entry| (json!({ "entry": entry }), false)),
            Request::WatchReview { card_id } => super::review_watch::Watch::capture(db, &card_id)
                .map(|watch| (json!({"watch":watch}), false)),
            Request::ReviewAffected { watch, keys } => watch
                .affected(db, keys.iter().map(String::as_str))
                .map(|affected| (json!({"affected":affected}), false)),
            Request::ReviewReceipt { entry } => {
                review_receipts::receipt(db, entry).map(|s| (s, false))
            }
            Request::ReviewLog { entries } => {
                review_receipts::resolve(db, entries).map(|s| (s, false))
            }
            Request::MediaCleanup { names } => {
                super::media_cleanup::eligible(db, names).map(|s| (s, false))
            }
            Request::RetainBeforeTrash { names } => {
                return super::media_cleanup::retain_before_trash(db, &names)
                    .map(|()| (Value::Null, false))
                    .map_err(|e| {
                        format!("Orbit Sync: Could not preserve attachment history. {e}")
                    });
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
            Request::StudyCards { ids, refs } => sets::cards(db, ids, refs).map(|s| (s, false)),
            Request::StudySets { id, refs } => {
                sets::list(db, id.as_deref(), refs).map(|s| (s, false))
            }
            Request::EditStudySet { edit } => sets::edit(db, edit, capture).map(|s| (s, false)),
            Request::ImportStudySets { source, sets } => {
                sets::import(db, &source, &sets, capture).map(|s| (s, false))
            }
            Request::TakeLocalChanges => local_changes::take(db).map(|s| (s, false)),
            Request::ObserveTables { rows } => {
                sync_sqlite::observe_tables(db, super::rows::TABLES.iter().map(|t| t.name))
                    .and_then(|()| {
                        // Only ordered local subscribers may consume these images.
                        // Keep note contents and scheduler JSON out of notifications.
                        if rows {
                            sync_sqlite::observe_rows(
                                db,
                                "cards",
                                &["id", "nid", "ord", "did", "queue", "due"],
                            )?;
                        }
                        Ok((Value::Null, false))
                    })
            }
            Request::TakeTableChanges => sync_sqlite::take_batch(db).map(|mut batch| {
                // SQL, scheduler calls and callbacks can all produce a
                // packet. A rolled-back insert must leave the watch armed.
                if backend.polling.load(Ordering::Relaxed)
                    && db.is_autocommit()
                    && outbox::has_pending(db).unwrap_or(false)
                {
                    backend.polling.store(false, Ordering::Relaxed);
                    batch["wake"] = json!(true);
                }
                (batch, false)
            }),
            Request::DeletionPreview { target, id } => {
                super::deletion::preview(db, target, &id).map(|s| (s, false))
            }
            Request::ReviewDays { boundaries } => {
                super::review_days::totals(db, &boundaries).map(|days| (days, false))
            }
            Request::LibraryItems => library::snapshot(db).map(|s| (s, false)),
            Request::Status => replica::status(db).map(|s| (s, false)),
            Request::Conflicts => conflicts::raw(db).map(|s| (s, false)),
            Request::InspectConflicts { before, card_id } => {
                conflicts::page(db, before, card_id).map(|s| (s, false))
            }
            Request::ResolveConflict {
                id,
                version,
                choice,
                ..
            } => conflicts::resolve(db, &id, &version, choice),
            Request::ApplyGroup { entries, .. } => backend
                .preparation
                .cancel(db)
                .and_then(|()| group::apply(db, entries)),
            Request::BeginApply {
                cursor,
                packet,
                verdict,
                ..
            } => backend
                .preparation
                .cancel(db)
                .and_then(|()| apply(db, cursor, packet, verdict, Some(&backend.preparation))),
            Request::ContinueApply { cursor, id, .. } => {
                backend.preparation.resume(db, cursor, &id)
            }
            Request::Apply {
                cursor,
                packet,
                verdict,
                ..
            } => backend
                .preparation
                .cancel(db)
                .and_then(|()| apply(db, cursor, packet, verdict, None)),
        };
        let (mut value, refresh) = result.map_err(|e| format!("Orbit Sync: {e}"))?;
        if may_refresh
            && value["changed"]
                .as_array()
                .is_some_and(|keys| !keys.is_empty())
        {
            backend.searches.clear();
        }
        if let Some(reviewer) = reviewer.as_mut() {
            if let Some(current) = reviewer.watch() {
                current.check_commit(db, &mut value);
                if value["turnInvalidated"] == true {
                    reviewer.retire();
                }
            }
            // A desktop renderer can own a separate presentation.
            if let Some(watch) = watch {
                watch.check_commit(db, &mut value);
            }
        }
        Ok((value, refresh))
    })?;
    if may_refresh
        && result["changed"]
            .as_array()
            .is_some_and(|keys| !keys.is_empty())
    {
        crate::study::prune_history(backend);
    }
    Ok(result.to_string())
}
