//! A study patch is one user action, even if it moves cards in opposite
//! directions. Calling both public scheduler methods would commit twice.
//! Combining undo entries afterwards cannot retract a packet that has
//! already left this device. A failed second save can also clear undo.
//!
//!   preview -> validate both lists under the collection lock
//!                    |
//!              one savepoint
//!              suspend -> restore -> optional set -> capture -> commit
//!                  |         |            |          |
//!                  +---------+------------+----------+-- error -> roll back all
//!
//! This module lives beside the scheduler's private helpers so Anki still
//! decides which queue each restored card belongs to and records undo.

use super::{BuryOrSuspendMode, CardQueue};
use crate::backend::Backend;
use crate::prelude::*;
use std::collections::HashSet;

impl Backend {
    pub fn orbit_study_patch(
        &self,
        suspend: Vec<i64>,
        restore: Vec<i64>,
        save_set: impl FnOnce(&rusqlite::Connection) -> rusqlite::Result<()>,
    ) -> std::result::Result<usize, String> {
        self.with_col(|col| {
            let mut seen = HashSet::new();
            if !suspend.iter().chain(&restore).all(|id| seen.insert(*id)) || seen.is_empty() {
                invalid_input!("Choose distinct cards.");
            }
            // Reject stale input before opening an undo step. A restore
            // may only target a suspended card, never a buried sibling.
            let load = |ids: Vec<i64>, suspended: bool| -> Result<Vec<Card>> {
                let ids = ids.into_iter().map(CardId).collect::<Vec<_>>();
                if ids.is_empty() {
                    return Ok(vec![]);
                }
                let cards = col.all_cards_for_ids(&ids, false)?;
                if cards.len() != ids.len()
                    || cards
                        .iter()
                        .any(|card| (card.queue == CardQueue::Suspended) != suspended)
                {
                    invalid_input!("The selection changed. Review the cards again.");
                }
                Ok(cards)
            };
            let suspend = load(suspend, false)?;
            let restore = load(restore, true)?;
            col.transact(Op::Custom("Apply study set".into()), |col| {
                if !suspend.is_empty() {
                    col.bury_or_suspend_cards_inner(suspend, BuryOrSuspendMode::Suspend)?;
                }
                if !restore.is_empty() {
                    col.unsuspend_or_unbury_searched_cards(restore)?;
                }
                // Membership belongs to this save but is independent of
                // scheduler undo. Only the card helpers above register
                // undo entries. Both kinds of rows reach capture together.
                save_set(&col.storage.db)?;
                Ok(())
            })?;
            Ok(col.undo_status().last_step)
        })
        .map_err(|e| e.message(self.i18n()))
    }
}
