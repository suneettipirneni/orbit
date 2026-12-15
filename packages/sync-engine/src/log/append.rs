//! The write half of an exchange. The caller still owns the log lock.
//! Each packet can depend on decisions for earlier packets in this batch,
//! so even a retry check must read through the same transaction.
//!
//!   old head 40 -> accept A at 41 -> reject changed bytes for B
//!                \____________________________________________/
//!                               rollback to 40
//!
//! Only a successful commit gives the caller permission to wake readers.
//! Page construction can still fail afterwards. Retrying the original
//! bytes must return the same decision without creating a new position.

use super::{checkpoint, compatibility, head, storage_error, Head};
use crate::{
    authority, fragments,
    media::Hints,
    protocol::{Exchange, Packet},
};
use http::StatusCode;
use rusqlite::{params, Connection, OptionalExtension, Transaction, TransactionBehavior};

/// Positions before and after this transaction, equal for a pure read
/// or a batch made entirely of previously committed operations.
pub(super) struct Commit {
    pub previous: i64,
    pub through: i64,
}

pub(super) fn commit(
    db: &mut Connection,
    rules: Option<crate::policy::Rules>,
    request: &Exchange,
    hints: &Hints,
    layout: super::packing::Layout,
) -> Result<Commit, StatusCode> {
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(storage_error)?;
    let old = head(&tx).map_err(storage_error)?;
    // A writer may have raised the minimum since HTTP admission.
    // Check inside the same transaction that assigns server order.
    let current = Head {
        cursor: old,
        minimum: rules
            .is_some()
            .then(|| compatibility::minimum(&tx))
            .transpose()
            .map_err(storage_error)?,
    };
    if !current.accepts(request.protocol) {
        return Err(StatusCode::UPGRADE_REQUIRED);
    }
    // The response would require discarded bytes. Stop before recording
    // even the first upload so the device can rebuild with its queue intact.
    if request.cursor < layout.expired {
        return Err(StatusCode::PRECONDITION_FAILED);
    }
    checkpoint::verify(&tx, request.cursor, old, request.checkpoint.as_deref())?;
    // A phone may have saved through 40 and received confirmation
    // that its upload was stored at 90. If a restore lost rows 81-90,
    // checking 40 alone would let a dependent edit arrive before its
    // parent. Check both promises before writing any part of the batch.
    if let Some(receipt) = &request.receipt {
        checkpoint::verify(&tx, receipt.cursor, old, Some(&receipt.checkpoint))?;
    }
    for (i, packet) in request.packets.iter().enumerate() {
        record(&tx, rules, request.protocol, packet, hints, i, layout)?;
    }
    let through = head(&tx).map_err(storage_error)?;
    // Media has no protocol floor. A read or duplicate upload must
    // never force another client to upgrade.
    if let (Some(version), Some(minimum)) = (request.protocol, current.minimum) {
        if through > old && version > minimum {
            compatibility::advance(&tx, version).map_err(storage_error)?;
        }
    }
    tx.commit().map_err(storage_error)?;
    Ok(Commit {
        previous: old,
        through,
    })
}

// The index is the packet's original slot in the request. Even a retry
// that adds no log row occupies a slot in the parallel media hints.
fn record(
    tx: &Transaction<'_>,
    rules: Option<crate::policy::Rules>,
    protocol: Option<u8>,
    packet: &Packet,
    hints: &Hints,
    i: usize,
    layout: super::packing::Layout,
) -> Result<(), StatusCode> {
    // Compare retries in SQLite without copying the ciphertext
    // back into the request handler.
    let prior: Option<bool> = tx
        .prepare_cached(layout.matches)
        .map_err(storage_error)?
        .query_row(params![packet.id, packet.body], |r| r.get(0))
        .optional()
        .map_err(storage_error)?;
    match prior {
        Some(false) => return Err(StatusCode::CONFLICT),
        Some(true) => return Ok(()),
        None => {}
    }
    let verdict = if let Some(version) = protocol {
        let rules = rules.ok_or(StatusCode::UPGRADE_REQUIRED)?;
        match fragments::record(tx, packet, version, rules)? {
            fragments::Record::AlreadyStored => return Ok(()),
            fragments::Record::Complete { id, header } => {
                Some(authority::decide_with(rules, version, tx, id, &header)?)
            }
            fragments::Record::Partial => Some("staged"),
            fragments::Record::Whole => {
                let length =
                    authority::upload_header(rules, &packet.body, packet.body.len(), version)?;
                Some(authority::decide_with(
                    rules,
                    version,
                    tx,
                    &packet.id,
                    &packet.body[..length],
                )?)
            }
        }
    } else {
        None
    };
    tx.execute(layout.insert, params![packet.id, packet.body])
        .map_err(storage_error)?;
    // Capture the position before inserting the digest. SQLite's
    // last_insert_rowid belongs to the most recent INSERT, which
    // could otherwise be a row in a completely different table.
    let cursor = tx.last_insert_rowid();
    let prefix = if protocol.is_some() {
        packet.body.as_str()
    } else {
        ""
    };
    checkpoint::append(tx, cursor, &packet.id, prefix, verdict).map_err(storage_error)?;
    if let Some(value) = verdict {
        tx.execute(
            "INSERT INTO decisions VALUES(?1,?2)",
            params![cursor, value],
        )
        .map_err(storage_error)?;
    } else {
        hints.record(tx, i, cursor).map_err(storage_error)?;
    }
    Ok(())
}
