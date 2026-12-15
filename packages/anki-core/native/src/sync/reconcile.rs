//! Replay folds the ordered stream into a confirmed base while keeping
//! unacknowledged local edits visible. Example for one note field, where
//! a peer's change D wins before our two offline changes B and C.
//!
//! ```text
//! event                   confirmed     visible   pending
//! offline A -> B -> C         A            C         2
//! peer A -> D accepted       D            C         2
//! own B conflicts            D            C         1
//! own C conflicts            D            D         0
//! ```
//!
//! A "shadow" is the private copy of a row's confirmed value while
//! local writes are waiting for a decision. The user keeps seeing the
//! working row, including the effects of those writes. For example, a
//! grade adjusts the daily counters in the same row as the deck name.
//! A rename arriving while that grade is queued updates the shadow.
//! When the phone reads its own grade back, it combines the counters
//! with the confirmed name and can show both in one update.
//!
//! Each rejected operation remains available for comparison. The last
//! echo releases the shadow. Deletion is special because showing a card
//! whose note has been removed would leave an invalid collection.
//!
//! Plan the complete operation before writing any visible row. A single
//! failed comparison must also protect the other rows in a compound edit,
//! especially the history and daily counters of a rejected grade.

pub(super) mod layouts;
mod parts;
mod presets;

use super::{apply::Decoded, conflicts, merge, names, review_time, versions};
use parts::PartMoves;
use rusqlite::{params, Connection, Error::InvalidQuery, OptionalExtension, Result};

// Each dirty key has a confirmed base and a count of outstanding local writes.
// Fold the server prefix against this base. Retain the user's working copy
// until its last echo. A clean echo does not invalidate Anki's undo stack.
pub(super) fn reconcile(
    tx: &Connection,
    cursor: i64,
    decoded: &Decoded,
    own: bool,
    fast: bool,
    layouts: layouts::Holds,
    scope: &mut super::review_scope::ReviewScope,
) -> Result<(Vec<String>, bool)> {
    let packet = &decoded.packet;
    let changes = &decoded.changes;
    let verdict = decoded.claims.verdict;
    let mut placement = None;
    let rejected = verdict == versions::Verdict::Conflict
        || versions::layouts::superseded(tx, &packet.body, changes)?;
    let decision = changes
        .iter()
        .any(|change| change.table == "orbit_resolutions");
    let mut plan = vec![];
    let mut references = presets::References::default();
    // An obsolete timer has no user choice to recover. Still consume
    // its ordered echo so the pending count and shadow retire normally.
    let restores_queue = decoded.claims.restores_queue;
    let mut conflict = rejected && !restores_queue;
    for change in changes {
        if fast && super::bulk::staged(change) {
            continue;
        }
        let spec = change.spec()?;
        let mut k = change.key.to_string();
        // A pending registration may have used another spelling of the
        // same catalog key. Fold both operations against one confirmed base.
        if spec.name == "tags" {
            let local: Option<String> = tx
                .prepare_cached(
                    "SELECT k FROM orbit_shadow WHERE kind='tags' AND k=?1 COLLATE unicase",
                )?
                .query_row([&k], |row| row.get(0))
                .optional()?;
            if let Some(key) = local {
                k = key;
            }
        }
        let live = spec.read(tx, &k)?;
        let shadow: Option<(String, i64)> = tx
            .prepare_cached("SELECT confirmed,pending FROM orbit_shadow WHERE kind=?1 AND k=?2")?
            .query_row(params![spec.name, k], |r| Ok((r.get(0)?, r.get(1)?)))
            .optional()?;
        let (base, count) = match shadow {
            Some((value, count)) => (
                serde_json::from_str(&value).map_err(|_| InvalidQuery)?,
                count,
            ),
            None if own => return Err(InvalidQuery),
            None => (live.clone(), 0),
        };
        // Compare decisions to their original rows. A correction owns only
        // its schedule and contribution to deck totals. A later answer
        // or competing decision invalidates the entire replacement.
        let merged = if restores_queue {
            Some(super::rollover::apply(&base, rejected))
        } else if rejected {
            None
        } else if decoded.projected && change.table == "revlog" && base != change.before {
            // A different card can already own this millisecond. Leave its
            // row intact and plan a separate write within this transaction.
            placement = review_time::plan(tx, change)?;
            placement.as_ref().map(|_| base.clone())
        } else if decision && change.table == "decks" {
            super::review::correct_deck(&change.before, &change.after, &base)
        } else if decision && change.table == "cards" && change.before.is_array() {
            super::review::correct_schedule(&change.before, &change.after, &base)
        } else if decision && change.table == "tags" && change.before.is_null() && base.is_array() {
            // Another device registered this tag while a recovered note
            // was offline. Its catalog preferences take precedence.
            Some(base.clone())
        } else if decision {
            // A recovered note inserts new cards instead of changing an
            // existing schedule. Both the note and its cards must be absent.
            (base == change.before).then(|| change.after.clone())
        } else {
            let current = super::review_cache::for_merge(tx, decoded, change, &base)?;
            merge::merge(
                change,
                &current,
                verdict == versions::Verdict::Rebased,
                versions::tag_delta(&packet.body),
            )
        };
        if let Some(value) = &merged {
            references.observe(spec.name, &base, value)?;
        } else {
            conflict = true;
        }
        plan.push((spec, k, live, base, merged, count));
    }
    // A conflict in one row preserves the entire operation as an alternative.
    if !conflict && !references.valid(tx)? {
        conflict = true;
    }
    // Applying just the revlog or just the schedule would corrupt review history.
    if conflict && !decision {
        tx.execute(
            "INSERT INTO orbit_conflicts VALUES(?1,?2,?3)",
            params![cursor, packet.id, packet.body],
        )?;
        conflicts::record(tx, cursor, packet, changes)?;
    }
    // A rejected decision leaves the original alternative open unless
    // another device resolved it first. Avoid recursive conflict records.
    if !conflict {
        if decision {
            conflicts::index_restore(tx, packet, changes)?;
            tx.execute(
                "INSERT INTO orbit_decisions VALUES(?1,?2)",
                params![packet.id, packet.body],
            )?;
        } else {
            conflicts::remember(tx, changes, packet)?;
        }
    }
    if !decoded.projected || own || conflict || fast || !layouts.is_empty() {
        scope.invalidate();
    }
    let mut changed = vec![];
    let mut removed_cards = vec![];
    let mut moves = PartMoves::default();
    tx.prepare_cached("UPDATE orbit_local SET enabled=0")?
        .execute([])?;
    for (spec, k, live, base, merged, count) in plan {
        let mut value = if conflict {
            base.clone()
        } else {
            merged.ok_or(InvalidQuery)?
        };
        if count > 0 {
            scope.invalidate();
        } else {
            scope.observe(spec.name, &live, &value);
        }
        if spec.name == "revlog" {
            if own {
                review_time::release(tx, spec, &k, &mut changed)?;
            }
            if !conflict {
                if let Some(slot) = placement.take() {
                    slot.publish(tx, spec, &packet.id, own && count > 1, &mut changed)?;
                }
            }
        }
        // A peer's packet retires zero of our writes. Our own echo retires
        // one, even when the server rejected it. The working row can show
        // the confirmed value once no newer local edit still depends on it.
        let mut count = count;
        if !layouts.is_empty() && (own || !conflict) {
            count += layouts.hold(tx, spec, &k, &base, &value)?;
        }
        let publish = count <= i64::from(own);
        if value[1] != base[1] || value[1] != live[1] {
            names::resolve(spec.name, tx, &base, &mut value, publish, &mut changed)?;
        }
        if !publish {
            tx.prepare_cached(
                "UPDATE orbit_shadow SET confirmed=?3,pending=?4 WHERE kind=?1 AND k=?2",
            )?
            .execute(params![
                spec.name,
                k,
                value.to_string(),
                count - i64::from(own)
            ])?;
            // An accepted peer deletion or our rejected creation invalidates
            // later edits to that identity. Keep the sealed proposals and
            // shadow counts for replay, but never show an orphaned card.
            // Our own successful delete may already have a local undo.
            if matches!(spec.name, "cards" | "notes")
                && !live.is_null()
                && value.is_null()
                && ((!own && !conflict && !base.is_null()) || (own && conflict && base.is_null()))
            {
                spec.write(tx, &k, &value)?;
                changed.push(spec.invalidation(&k));
                if spec.name == "cards" {
                    removed_cards.push(k);
                }
            }
        } else {
            if own {
                tx.prepare_cached("DELETE FROM orbit_shadow WHERE kind=?1 AND k=?2")?
                    .execute(params![spec.name, k])?;
            }
            if value != live {
                if value.is_null() && super::container_overlay::hold(tx, spec.name, &k, &live)? {
                    continue;
                }
                changed.push(spec.invalidation(&k));
                if PartMoves::moves(spec, &live, &value) {
                    moves.release(tx, spec, k, &live, value)?;
                } else {
                    spec.write(tx, &k, &value)?;
                }
            } else if own && conflict && decoded.projected && spec.name == "cards" {
                // The accepted peer grade can be byte-identical to ours.
                // Retire our undo and refresh the session even in that case.
                changed.push(spec.invalidation(&k));
            }
        }
    }
    layouts.finish(tx, &mut moves, &mut changed)?;
    moves.install(tx)?;
    for card in removed_cards {
        super::tombstones::retire_grades(tx, &card, &mut changed)?;
    }
    super::container_overlay::finish(tx, &decoded.claims.parents, own, !conflict, &mut changed)?;
    Ok((changed, conflict))
}
