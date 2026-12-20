//! Installed beside Anki's private UndoManager. Keep its transaction, step
//! numbers and inverse generation intact when the replica advances.
//!
//! Suppose the phone answers card A, then receives a review of card B
//! in the same deck. Undo on the phone should remove A's contribution
//! without rolling back B. An old snapshot of the deck alone cannot do
//! that. Check which local steps are still safe and account for the new
//! progress when preparing the inverse operation. Never offer an old
//! answer as undoable after its own scheduling state has changed.

use std::collections::{HashMap, HashSet};

use super::{UndoableChange as Change, UndoableOp};
use crate::card::undo::UndoableCardChange as CardChange;
use crate::collection::undo::UndoableCollectionChange as CollectionChange;
use crate::decks::{immediate_parent_name, undo::UndoableDeckChange as DeckChange};
use crate::prelude::*;
use crate::revlog::undo::UndoableRevlogChange as LogChange;
use crate::revlog::RevlogEntry;
use crate::scheduler::queue::undo::UndoableQueueChange as QueueChange;
use crate::storage::SqliteStorage;

type Decks = HashMap<DeckId, Deck>;

impl Collection {
    // GetUndoStatus.last_step is an allocation counter. After an undo it
    // no longer identifies the review at the top of the stack.
    pub(crate) fn orbit_review_steps(&self) -> Vec<usize> {
        self.orbit_review_counters().collect()
    }

    fn orbit_review_counters(&self) -> impl Iterator<Item = usize> + '_ {
        self.state
            .undo
            .undo_steps
            .iter()
            .take_while(|step| matches!(step.kind, Op::AnswerCard))
            .map(|step| step.counter)
    }

    // Anki queues store card IDs and modification times, not rendered
    // fields. Like a local note edit, a content-only prefix can keep the
    // queue. The host must still check the note behind the issued face.
    pub(crate) fn orbit_after_sync(&mut self, before: Decks, result: &mut serde_json::Value) {
        // Consume this local proof before the bridge sees the response.
        let separate = result
            .as_object_mut()
            .and_then(|map| map.remove("reviewDecks"))
            .is_some_and(|ids| self.orbit_separate_reviews(&ids));
        let keys = &result["changed"];
        let content_only = keys.as_array().is_some_and(|rows| {
            !rows.is_empty()
                && rows.iter().all(|row| {
                    matches!(
                        row.as_str()
                            .and_then(|key| key.split_once(':'))
                            .map(|(table, _)| table),
                        Some(
                            "notes"
                                | "tags"
                                | "library"
                                | "orbit_sets"
                                | "orbit_set_cards"
                                | "orbit_resolutions"
                        )
                    )
                })
        });
        if !content_only {
            self.clear_caches();
            if !separate {
                self.clear_study_queues();
                self.state.scheduler_info = None;
            }
        }
        // A note edit can expire an earlier answer's inverse even when
        // the next card stays put. In that case refresh the undo controls.
        // Selecting a deck also creates an undo step. Only the leading
        // AnswerCard steps are reachable from the review controls.
        let reviews = self.orbit_review_counters().count();
        self.orbit_refresh_undo(before, keys);
        if (content_only || separate) && self.orbit_review_counters().count() == reviews {
            result["queueUnchanged"] = true.into();
        }
    }

    // Siblings can share parent limits. Require different top-level
    // names, using the same separator and case folding as deck lookup.
    // Missing decks or filtered study require full scheduler validation.
    fn orbit_separate_reviews(&self, ids: &serde_json::Value) -> bool {
        let Some(ids) = ids.as_array() else {
            return false;
        };
        let Ok(Some(active)) = self.storage.get_deck(self.get_current_deck_id()) else {
            return false;
        };
        fn root(deck: &Deck) -> unicase::UniCase<&str> {
            unicase::UniCase::new(
                deck.name
                    .as_native_str()
                    .split('\x1f')
                    .next()
                    .unwrap_or_default(),
            )
        }
        !active.is_filtered()
            && !ids.is_empty()
            && ids.iter().all(|value| {
                let Some(id) = value.as_i64() else {
                    return false;
                };
                id != active.id.0
                    && self
                        .storage
                        .get_deck(DeckId(id))
                        .ok()
                        .flatten()
                        .is_some_and(|other| !other.is_filtered() && root(&other) != root(&active))
            })
    }

    // Called under the same collection lock as the incoming write. Read only
    // decks referenced by reachable reviews, never the entire collection.
    pub(crate) fn orbit_review_decks(&self) -> Decks {
        let undo = &self.state.undo;
        let grades = |step: &&UndoableOp| matches!(step.kind, Op::AnswerCard);
        let mut decks = Decks::new();
        for step in undo
            .undo_steps
            .iter()
            .take_while(grades)
            .chain(undo.redo_steps.iter().rev().take_while(grades))
        {
            for change in &step.changes {
                if let Change::Deck(DeckChange::Updated(deck)) = change {
                    if let std::collections::hash_map::Entry::Vacant(slot) = decks.entry(deck.id) {
                        if let Ok(Some(live)) = self.storage.get_deck(deck.id) {
                            slot.insert(live);
                        }
                    }
                }
            }
        }
        decks
    }

    pub(crate) fn orbit_refresh_undo(&mut self, before: Decks, keys: &serde_json::Value) {
        let undo = &self.state.undo;
        if undo.undo_steps.is_empty() && undo.redo_steps.is_empty() {
            return;
        }
        // The incoming transaction has already committed. If we cannot prove
        // an inverse is safe, expire it without failing the sync receipt.
        let Some(changed) = keys.as_array().and_then(|rows| {
            rows.iter()
                .map(|k| k.as_str())
                .collect::<Option<HashSet<_>>>()
        }) else {
            return self.discard_undo_and_study_queues();
        };
        if changed.iter().any(|key| {
            matches!(
                key.split(':').next(),
                Some("config" | "deck_config" | "notetypes" | "fields" | "templates")
            )
        }) {
            return self.discard_undo_and_study_queues();
        }
        let Ok(times) = self.storage.get_collection_timestamps() else {
            return self.discard_undo_and_study_queues();
        };
        let after = self.orbit_review_decks();
        let safe = |step: &mut UndoableOp| {
            refresh_step(
                step,
                &changed,
                &before,
                &after,
                times.collection_change,
                &self.storage,
            )
            .is_some()
        };

        // Never skip past a stale step to undo a different action. The two
        // stacks grow in opposite directions.
        let undo = &mut self.state.undo;
        if let Some(index) = undo.undo_steps.iter_mut().position(|step| !safe(step)) {
            undo.undo_steps.truncate(index);
        }
        if let Some(index) = undo.redo_steps.iter_mut().rposition(|step| !safe(step)) {
            undo.redo_steps.drain(..=index);
        }
    }
}

fn refresh_step(
    step: &mut UndoableOp,
    changed: &HashSet<&str>,
    before: &Decks,
    after: &Decks,
    modified: TimestampMillis,
    storage: &SqliteStorage,
) -> Option<()> {
    if !matches!(step.kind, Op::AnswerCard) {
        return None;
    }
    let touched = |kind: &str, id: i64| changed.contains(format!("{kind}:[{id}]").as_str());
    for change in &mut step.changes {
        match change {
            Change::Card(CardChange::Updated(card))
                if !touched("cards", card.id.0) && !touched("notes", card.note_id.0) => {}
            Change::Revlog(LogChange::Added(log) | LogChange::Removed(log))
                if !touched("revlog", log.id.0) && !touched("cards", log.cid.0) => {}
            Change::Revlog(LogChange::Added(log)) if !touched("cards", log.cid.0) => {
                relocate_review(storage, log)?;
            }
            Change::Deck(DeckChange::Updated(saved)) => {
                let prior = before.get(&saved.id)?;
                let live = after.get(&saved.id)?;
                if touched("decks", saved.id.0) {
                    rebase_deck(saved, prior, live)?;
                }
            }
            Change::Collection(CollectionChange::Modified(time)) => *time = modified,
            Change::Queue(
                QueueChange::CardAnswered(update) | QueueChange::CardAnswerUndone(update),
            ) => {
                // Force a rebuild even if a new queue happens to have the
                // same millisecond timestamp as the invalidated one.
                update.queue_build_time = TimestampMillis(0);
            }
            // Complex actions such as leech tagging require their own rules.
            _ => return None,
        }
    }
    Some(())
}

// The first grade in server order keeps the original millisecond.
// Never let Undo remove that card's history on behalf of a later one.
// Rebind only to a proven current receipt with identical review data.
fn relocate_review(storage: &SqliteStorage, log: &mut RevlogEntry) -> Option<()> {
    let stamp: i64 = storage
        .db
        .query_row(
            "SELECT s.stamp FROM orbit_review_slots s JOIN orbit_review_heads h
         ON h.id=s.op AND h.cid=s.cid WHERE s.original=?1 AND s.cid=?2 AND s.held_by IS NULL",
            rusqlite::params![log.id.0, log.cid.0],
            |row| row.get(0),
        )
        .ok()?;
    log.id = RevlogId(stamp);
    let live = storage.get_revlog_entry(log.id).ok()??;
    (live == *log).then_some(())
}

// A grade saves entire deck rows, including ancestors. Carry the difference
// between the saved and pre-sync totals onto the newly visible deck, so undo
// preserves other reviews, elapsed time and renames. Redo uses the same math.
fn rebase_deck(saved: &mut Deck, prior: &Deck, live: &Deck) -> Option<()> {
    let parent = immediate_parent_name;
    if prior.kind != live.kind
        || parent(prior.name.as_native_str()) != parent(live.name.as_native_str())
    {
        return None;
    }
    let day = live.common.last_day_studied;
    if prior.common.last_day_studied != day
        && !(prior.common.last_day_studied < day && saved.common.last_day_studied == day)
    {
        return None;
    }
    let mut result = live.clone();
    crate::decks::orbit::apply_daily_delta(&prior.common, &saved.common, &mut result.common)?;
    if result.common.milliseconds_studied < 0 {
        return None;
    }
    *saved = result;
    Some(())
}
