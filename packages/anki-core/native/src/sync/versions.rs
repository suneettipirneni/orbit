//! Clients describe *which* values they changed and which operation they
//! observed. Only the server advances the accepted version of each resource.
//!
//! There are two histories for one resource while this replica is ahead.
//!
//! ```text
//! confirmed head P -> local proposal A -> local proposal B
//! accepted log   P -> peer operation X -> conflict A -> conflict B
//! ```
//!
//! B must name A as its parent. Replacing it with P or X during retry
//! would pretend the scheduler had seen a history it never observed.
//! Local proposals therefore persist separately from confirmed versions.
//! The server compares the submitted parents in append order. On replay,
//! recompute the opaque resource set before trusting the claimed scope.
//!
//! ```text
//!   local write -> propose -> durable outbox -> relay
//!                                                |
//!   live database <- confirm <- verify <- ordered decision
//! ```
//!
//! This module owns the two SQLite histories. Follow header.rs for the
//! wire layout, policy.rs for which edits can be rebased, resources.rs
//! for the opaque IDs and verify.rs for checks independent of SQLite.

pub(super) mod containers;
mod header;
pub(super) mod layouts;
mod policy;
pub(super) mod presets;
mod resources;
mod verify;

use super::{
    rollover::{self, Intent},
    rows::Change,
};
use header::SEED;
pub(super) use header::{has_layouts, predecessor, single_claim, split, tag_delta};
pub(super) use layouts::current as layout_current;
pub(super) use resources::{schedule_resource, tracks_guids};
use rusqlite::{params, Connection, Error::InvalidQuery, OptionalExtension, Result};
use serde::Deserialize;
pub(super) use verify::{verify, Claims};

#[derive(Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Verdict {
    Accepted,
    Rebased,
    Conflict,
    Staged,
    Legacy,
}

// Called inside the transaction that saved the local edit. Prefer the
// latest pending proposal over the confirmed parent. This preserves the
// order of consecutive offline answers even if the app restarts.
pub(super) fn propose(
    db: &Connection,
    id: &str,
    changes: &[Change],
    intent: Intent,
) -> Result<String> {
    let secret = super::packet::secret(db)?;
    let mut guards = containers::collect(&secret, changes)?;
    let scoped = layouts::collect(&secret, changes, &mut guards)?;
    let preset_keys = presets::collect(&secret, changes, &mut guards)?;
    let marker = if intent == Intent::RestoreQueue {
        rollover::validate(changes)?;
        header::RESTORE_QUEUE
    } else if !preset_keys.is_empty() {
        header::PRESETS
    } else if scoped {
        header::LAYOUT
    } else if guards.is_empty() {
        policy::marker(changes, true)
    } else {
        header::GUARDED
    };
    let mut keys = resources::keys(&secret, changes, tag_delta(marker), true, scoped)?;
    keys.extend(preset_keys);
    let mut header = header::prefix(marker, keys.len());
    containers::propose(db, id, guards, &mut header)?;
    let mut previous = db.prepare_cached(
        "SELECT coalesce(
        (SELECT op FROM orbit_proposals WHERE resource=?1 ORDER BY seq DESC LIMIT 1),
        (SELECT op FROM orbit_versions WHERE resource=?1),?2)",
    )?;
    let mut enqueue =
        db.prepare_cached("INSERT INTO orbit_proposals(resource,op) VALUES(?1,?2)")?;
    for key in keys {
        let parent: String = previous.query_row(params![key, SEED], |r| r.get(0))?;
        header.push_str(&key);
        header.push_str(&parent);
        // A day boundary checks the schedule but never becomes the
        // parent of a grade. See rollover.rs for the two-device case.
        if intent == Intent::Edit {
            enqueue.execute(params![key, id])?;
        }
    }
    Ok(header)
}

// Parent comparisons must happen against the live prefix, even when
// verification ran on a background thread.
pub(super) fn confirm(
    db: &Connection,
    id: &str,
    body: &str,
    claims: &Claims,
    staged: bool,
) -> Result<()> {
    if matches!(claims.verdict, Verdict::Legacy | Verdict::Conflict) {
        return Ok(());
    }
    let header = &body[..claims.header_len];
    if header::guarded(header) {
        containers::confirm(db, id, header)?;
    }
    // The staged path advances the ordinary keys in a single INSERT.
    if staged {
        return Ok(());
    }
    let mut get = db.prepare_cached("SELECT op FROM orbit_versions WHERE resource=?1")?;
    let mut put = db.prepare_cached("INSERT OR REPLACE INTO orbit_versions VALUES(?1,?2)")?;
    // A rebase still advances the confirmed head. Only a strict
    // acceptance promises the author saw the previous head exactly.
    for (key, (_, parent)) in claims.keys.iter().zip(header::pairs(header)?) {
        if claims.verdict == Verdict::Accepted {
            let last: Option<String> = get.query_row([key], |r| r.get(0)).optional()?;
            if last.as_deref().unwrap_or(SEED) != parent {
                return Err(InvalidQuery);
            }
        }
        if !claims.restores_queue {
            put.execute(params![key, id])?;
        }
    }
    Ok(())
}
