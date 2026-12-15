//! Check a relay decision against the decrypted edit before touching SQLite.
//! The relay sees the header, so it cannot tell if a device labeled a
//! grade as a flag assignment. Rebuild the expected marker and every
//! opaque key from the actual rows. A mismatch stops replay at this
//! position instead of advancing the cursor past unverified content.
//!
//! This can happen on a worker. Only confirm() on the writer knows
//! which parents are current after all earlier entries have committed.

use super::{containers, header, layouts, policy, presets, resources, Verdict};
use crate::sync::packet::Payload;
use rusqlite::{Error::InvalidQuery, Result};

// Verify the encrypted payload really touches the advertised resources.
// An accepted operation becomes the next parent even when a local schema
// guard needs to retain its content for manual recovery.
pub(in crate::sync) struct Claims {
    // Reuse the verified boundary at commit time. The header may be
    // small even if the encrypted payload is many megabytes.
    pub(super) header_len: usize,
    pub keys: Vec<String>,
    pub parents: Vec<containers::Parent>,
    pub initial: bool,
    pub restores_queue: bool,
    pub verdict: Verdict,
}

pub(in crate::sync) fn verify(
    secret: &[u8],
    body: &str,
    payload: &Payload,
    verdict: Option<Verdict>,
) -> Result<Claims> {
    let changes = &payload.changes;
    let verdict = verdict.ok_or(InvalidQuery)?;
    let (header, _) = header::split(body)?;
    // Early collections had no public version header. Only operations
    // available then may use that exception. Newer domains must always
    // carry their claims, even while reading a mixed history.
    if header.is_empty()
        && verdict == Verdict::Legacy
        && !changes.iter().any(|c| {
            matches!(
                c.table.as_str(),
                "config" | "library" | "orbit_sets" | "orbit_set_cards"
            )
        })
    {
        return Ok(Claims {
            header_len: 0,
            keys: vec![],
            parents: vec![],
            initial: false,
            restores_queue: false,
            verdict,
        });
    }
    // Replaying a v1 log must reproduce its original whole-column claims.
    let delta = header::tag_delta(header);
    let mut parents = vec![];
    let mut keys = resources::keys(
        secret,
        changes,
        delta,
        payload.tracks_guids,
        header::has_layouts(header),
    )?;
    let restores_queue = header.starts_with(header::RESTORE_QUEUE);
    let expected = if restores_queue {
        super::rollover::validate(changes)?;
        header::RESTORE_QUEUE
    } else if header::guarded(header) {
        let mut guards = containers::collect(secret, changes)?;
        let scoped = header::has_layouts(header) && layouts::collect(secret, changes, &mut guards)?;
        // The replica must reproduce exactly the claim set of the
        // original sender. A queued v5 import can include a preset but
        // its authenticated header predates preset versions.
        let marker = if header.starts_with(header::PRESETS) {
            let presets = presets::collect(secret, changes, &mut guards)?;
            if presets.is_empty() {
                return Err(InvalidQuery);
            }
            keys.extend(presets);
            header::PRESETS
        } else if scoped {
            header::LAYOUT
        } else {
            header::GUARDED
        };
        parents = containers::verify(guards, header)?;
        marker
    } else {
        policy::marker(changes, delta)
    };
    if !header.starts_with(expected)
        || matches!(verdict, Verdict::Staged | Verdict::Legacy)
        || (verdict == Verdict::Rebased && !policy::allows_rebase(expected))
    {
        return Err(InvalidQuery);
    }
    let keys: Vec<_> = keys.into_iter().collect();
    let pairs = header::pairs(header)?;
    if keys.len() != pairs.len() {
        return Err(InvalidQuery);
    }
    // The bulk writer may insert all keys at once only when each parent
    // names the seed. A mixed batch still needs per-key comparisons.
    let mut initial = !restores_queue && verdict == Verdict::Accepted;
    for (key, (advertised, parent)) in keys.iter().zip(pairs) {
        if advertised != key {
            return Err(InvalidQuery);
        }
        initial &= parent == header::SEED;
    }
    Ok(Claims {
        header_len: header.len(),
        keys,
        parents,
        initial,
        restores_queue,
        verdict,
    })
}
