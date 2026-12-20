//! Inbound operations and the cursor commit together. A crash can leave
//! either side of a packet boundary durable, never half a review.
//!
//! Distinguish receipt of one wire packet from publication of a logical
//! operation. A fragment has its own wire ID. Only a completed operation
//! can own a schedule or resolve a conflict.
//!
//! ```text
//! old cursor  -> require a matching recorded wire ID
//! next cursor -> stage a fragment OR publish a verified operation
//! gap         -> stop before touching any state
//! ```
//!
//! Large payloads can leave this call for background preparation. Starting
//! that job is reversible. The last fragment is acknowledged only when
//! the owner returns to publish the decoded operation successfully.

use super::{
    bulk, fragments,
    packet::{self, Packet},
    reconcile::reconcile,
    review_scope::ReviewScope,
    rows::Change,
    versions, Preparation,
};
use crate::checkpoint::Stream::Collection;
use rusqlite::{params, Connection, Error::InvalidQuery, Result, Transaction};
use serde_json::{json, Value};

// The cooperative bridge uses a separate result for an unreadable
// operation. It deliberately has no "changed" array. An empty array
// normally means "committed, nothing to redraw" and would let a caller
// continue to the next position. Here the transaction must roll back.
//
//   41 saved   42 fails verification   43 depends on 42
//      |                |                       |
//   keep 41        retry from 41          never apply 43 yet
//
// Only report this from fragment checks or the pure packet decoder.
// A failed database write, cancellation or stale worker is a different
// failure and must retain its original error for ordinary recovery.
pub(super) fn invalid_packet() -> (Value, bool) {
    (json!({"invalidPacket":true}), false)
}

pub(super) fn apply(
    db: &Connection,
    cursor: i64,
    packet: Packet,
    verdict: Option<versions::Verdict>,
    preparation: Option<&Preparation>,
) -> Result<(Value, bool)> {
    let tx = db.unchecked_transaction()?;
    let previous: i64 = tx.query_row("SELECT cursor FROM orbit_stream", [], |r| r.get(0))?;
    if cursor <= previous {
        let seen: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM orbit_received WHERE id=?1 AND cursor=?2)",
            params![packet.id, cursor],
            |r| r.get(0),
        )?;
        if !seen {
            return Err(InvalidQuery);
        }
        return Ok((json!({"changed":[]}), false));
    }
    if cursor != previous + 1 {
        return Err(InvalidQuery);
    }
    let wire_id = packet.id.clone();
    let received = match fragments::receive(&tx, packet) {
        Err(InvalidQuery) if preparation.is_some() => return Ok(invalid_packet()),
        result => result?,
    };
    let Some(packet) = received else {
        if !matches!(
            verdict,
            Some(versions::Verdict::Staged | versions::Verdict::Legacy)
        ) {
            return Err(InvalidQuery);
        }
        tx.prepare_cached("INSERT INTO orbit_received VALUES(?1,?2)")?
            .execute(params![wire_id, cursor])?;
        Collection.advance(&tx, cursor, &wire_id, &wire_id)?;
        tx.commit()?;
        return Ok((json!({"changed":[]}), false));
    };
    let secret = packet::secret(&tx)?;
    if let Some(job) = preparation.filter(|_| packet.body.len() > fragments::SIZE) {
        // No receipt yet. The preceding pieces stay durable until publish.
        return job.start(cursor, wire_id, secret, packet, verdict);
    }
    // The synchronous diagnostic API still throws on malformed input.
    // The session needs a machine-readable pause across the native bridge.
    let decoded = match Decoded::new(&secret, packet, verdict) {
        Err(InvalidQuery) if preparation.is_some() => return Ok(invalid_packet()),
        result => result?,
    };
    publish(tx, cursor, &wire_id, decoded, false)
}

pub(super) struct Decoded {
    pub packet: Packet,
    pub changes: Vec<Change>,
    pub claims: versions::Claims,
    pub projected: bool,
}

impl Decoded {
    pub fn new(secret: &[u8], packet: Packet, verdict: Option<versions::Verdict>) -> Result<Self> {
        let payload = packet::open(secret, &packet)?;
        let claims = versions::verify(secret, &packet.body, &payload, verdict)?;
        Ok(Self {
            packet,
            changes: payload.changes,
            claims,
            projected: payload.projected,
        })
    }
}

pub(super) fn publish(
    tx: Transaction<'_>,
    cursor: i64,
    wire_id: &str,
    decoded: Decoded,
    staged: bool,
) -> Result<(Value, bool)> {
    let mut scope = ReviewScope::default();
    let (changed, conflict) = write(&tx, cursor, wire_id, decoded, staged, &mut scope)?;
    tx.commit()?;
    let refresh = !changed.is_empty();
    let mut result = json!({"conflict":conflict});
    result["changed"] = Value::Array(changed.into_iter().map(Value::String).collect());
    if refresh {
        scope.attach(&mut result);
    }
    Ok((result, refresh))
}

// The caller controls the commit boundary. Small operations may share
// a commit but always advance the logical cursor and versions in order.
pub(super) fn write(
    tx: &Connection,
    cursor: i64,
    wire_id: &str,
    decoded: Decoded,
    staged: bool,
    scope: &mut ReviewScope,
) -> Result<(Vec<String>, bool)> {
    let Decoded {
        packet,
        changes,
        claims,
        ..
    } = &decoded;
    tx.prepare_cached("INSERT INTO orbit_received VALUES(?1,?2)")?
        .execute(params![wire_id, cursor])?;
    // The transport receipt deduplicates a retried page. The original ID
    // identifies the decision, conflict or grade across all replicas.
    if packet.id != wire_id {
        tx.execute("DELETE FROM orbit_fragments WHERE id=?1", [&packet.id])?;
        tx.prepare_cached("INSERT INTO orbit_received VALUES(?1,?2)")?
            .execute(params![packet.id, cursor])?;
    }
    // Only the oldest pending packet can be acknowledged. A reordered
    // echo would decrement the wrong shadow count and expose stale rows.
    let own = tx
        .prepare_cached(
            "DELETE FROM orbit_outbox WHERE id=?1 AND body=?2
         AND seq=(SELECT min(seq) FROM orbit_outbox)",
        )?
        .execute(params![packet.id, packet.body])?
        == 1;
    if !own
        && tx
            .prepare_cached("SELECT EXISTS(SELECT 1 FROM orbit_outbox WHERE id=?1)")?
            .query_row([&packet.id], |r| r.get::<_, bool>(0))?
    {
        return Err(InvalidQuery);
    }
    if own {
        if decoded.projected && packet.body.len() > fragments::SIZE {
            tx.execute("DELETE FROM orbit_large_reviews WHERE op=?1", [&packet.id])?;
        }
        // Clearing both proposal indexes one entry at a time can cost more
        // than the import itself. Only truncate after the last pending echo.
        if tx
            .prepare_cached("SELECT EXISTS(SELECT 1 FROM orbit_outbox)")?
            .query_row([], |r| r.get::<_, bool>(0))?
        {
            tx.prepare_cached("DELETE FROM orbit_proposals WHERE op=?1")?
                .execute([&packet.id])?;
        } else {
            tx.execute("DELETE FROM orbit_proposals", [])?;
        }
    }
    // Snapshot the visible layout before confirm changes the generation.
    let layouts = super::reconcile::layouts::Holds::prepare(tx, &decoded, own)?;
    versions::confirm(tx, &packet.id, &packet.body, claims, staged)?;
    if staged {
        // Staged claims all name the seed. A UNIQUE violation rejects a
        // stale parent and rolls back the receipt and any outbox changes.
        let inserted = tx.execute(
            "INSERT INTO orbit_versions SELECT resource, ?1 FROM temp.orbit_new_keys",
            [&packet.id],
        )?;
        if inserted != claims.keys.len() {
            return Err(InvalidQuery);
        }
    }
    let fast = staged && layouts.is_empty() && bulk::can_publish(tx, own)?;
    let (mut changed, conflict) = reconcile(tx, cursor, &decoded, own, fast, layouts, scope)?;
    if fast {
        bulk::publish(tx, own, conflict, changes, &mut changed)?;
    }
    if !changed.is_empty() {
        tx.prepare_cached(
            "UPDATE col SET mod=max(mod+1,CAST(unixepoch('subsec')*1000 AS INTEGER))",
        )?
        .execute([])?;
    }
    tx.prepare_cached("UPDATE orbit_local SET enabled=1")?
        .execute([])?;
    Collection.advance(tx, cursor, wire_id, &packet.id)?;
    Ok((changed, conflict))
}
