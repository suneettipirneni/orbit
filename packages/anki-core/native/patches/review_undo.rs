//! Installed beside Anki's private UndoManager. Keep its transaction, step
//! numbers and inverse generation intact when the replica advances.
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
        self.state
            .undo
            .undo_steps
            .iter()
            .take_while(|step| matches!(step.kind, Op::AnswerCard))
            .map(|step| step.counter)
            .collect()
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
