//! Inspect encrypted alternatives locally. Decisions use the same atomic
//! journal and ordered echo as an ordinary edit, including after restart.
//!
//! A conflict is a saved alternative that could not safely become live.
//! Opening the inbox changes nothing. Choosing an option creates another
//! operation so the user's decision can reach the other devices too.
//!
//! ```text
//! inspect -> compute comparison and version -> display
//!                                                 |
//! resolve <- check version again <--- ID, version, choice
//!    |
//!    +-> keep current, or restore the verified alternative
//!    +-> save decision and queue it together
//! ```
//!
//! The version is a fingerprint of the comparison, including hidden values.
//! If another grade arrived while the dialog was open, the old choice must
//! fail. Otherwise the user might replace an answer they never saw.

mod additions;
mod branches;
mod by_card;
mod notes;
mod receipts;
mod restore;
mod reviews;
mod searches;
use super::{
    journal,
    packet::{decrypt, Packet},
    rows::Change,
    status,
};
pub(super) use receipts::{index_restore, install_receipts};
pub(super) use reviews::remember;
use rusqlite::{params, Connection, Error::InvalidQuery, Result};
use serde::Deserialize;
use serde_json::{json, Value};

pub(super) fn install(db: &Connection) -> Result<()> {
    branches::install(db)?;
    by_card::install(db)
}

// A lookup by card and a lookup by predecessor answer different questions.
// Keep both in the transaction that saved the encrypted packet. Otherwise a
// crash could leave a visible alternative that the inspector cannot find.
pub(super) fn record(
    db: &Connection,
    cursor: i64,
    packet: &Packet,
    changes: &[Change],
) -> Result<()> {
    by_card::record(db, cursor, changes)?;
    branches::link(db, cursor, packet, changes)
}

pub(super) fn raw(db: &Connection) -> Result<Value> {
    let mut stmt = db.prepare_cached(
        "SELECT cursor,id,body FROM orbit_conflicts ORDER BY cursor DESC LIMIT 50",
    )?;
    let mut entries = vec![];
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let packet = Packet {
            id: row.get(1)?,
            body: row.get(2)?,
        };
        entries.push(
            json!({"cursor":row.get::<_,i64>(0)?,"id":packet.id,"changes":decrypt(db,&packet)?}),
        );
    }
    Ok(json!({"entries":entries}))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Choice {
    Keep,
    Restore,
}

struct Preview {
    view: Value,
    edits: Vec<Change>,
}

fn live(db: &Connection, change: &Change) -> Result<Value> {
    change.spec()?.read(db, &change.key.to_string())
}

fn preview(db: &Connection, packet: Packet, cursor: i64) -> Result<(Preview, Vec<String>)> {
    let steps = branches::load(db, packet)?;
    let last = steps.last().ok_or(InvalidQuery)?;
    let changes = &last.changes;
    let mut result = if let Some(review) = reviews::preview(db, &steps)? {
        review
    } else if !crate::sync::versions::layout_current(db, &last.packet.body, changes)? {
        notes::obsolete(db, last)?
    } else if let Some(addition) = additions::preview(db, changes)? {
        addition
    } else if !changes.is_empty()
        && changes
            .iter()
            .all(|c| c.table == "library" && c.key[0] == "savedFilters")
    {
        searches::preview(db, changes)?
    } else if let [change] = changes.as_slice() {
        notes::preview(db, change, &last.labels)?
    } else {
        Preview {
            view: json!({"kind":"other","fields":[]}),
            edits: vec![],
        }
    };
    let view = &mut result.view;
    view["cursor"] = json!(cursor);
    view["id"] = json!(last.packet.id);
    view["tables"] = json!(changes
        .iter()
        .map(|c| &c.table)
        .collect::<std::collections::BTreeSet<_>>());
    view["canRestore"] = json!(!result.edits.is_empty());
    // Bind the button to exactly what was compared, including hidden
    // schedule and counter values. No client-supplied rows are accepted.
    let ids: Vec<_> = steps.into_iter().map(|s| s.packet.id).collect();
    let bytes = serde_json::to_vec(&(&view, &result.edits, &ids)).map_err(|_| InvalidQuery)?;
    view["version"] = json!(hex::encode(ring::digest::digest(
        &ring::digest::SHA256,
        &bytes
    )));
    Ok((result, ids))
}

pub(super) fn page(db: &Connection, before: Option<i64>, card_id: Option<i64>) -> Result<Value> {
    // Filter BEFORE limiting the page. Ten newer note edits must never
    // hide an older grade from the card inspector. Fetch one extra row to
    // detect a next page without decrypting that eleventh comparison.
    let cursor = before.unwrap_or(i64::MAX);
    let (mut stmt, total) = if let Some(cid) = card_id {
        let count: i64 = db
            .prepare_cached("SELECT count(*) FROM orbit_open_reviews WHERE cid=?1")?
            .query_row([cid], |row| row.get(0))?;
        (
            db.prepare_cached(
                "SELECT cursor,id,body FROM orbit_open_reviews WHERE cursor<?1 AND cid=?2
                 ORDER BY cursor DESC LIMIT 11",
            )?,
            json!(count),
        )
    } else {
        (
            db.prepare_cached(
                "SELECT cursor,id,body FROM orbit_open_conflicts WHERE cursor<?1
                 ORDER BY cursor DESC LIMIT 11",
            )?,
            status(db)?["conflicts"].clone(),
        )
    };
    let mut rows = match card_id {
        Some(cid) => stmt.query([cursor, cid])?,
        None => stmt.query([cursor])?,
    };
    let mut entries = vec![];
    let mut next = None;
    while let Some(row) = rows.next()? {
        if entries.len() == 10 {
            next = entries.last().and_then(|v: &Value| v["cursor"].as_i64());
            break;
        }
        let packet = Packet {
            id: row.get(1)?,
            body: row.get(2)?,
        };
        entries.push(preview(db, packet, row.get(0)?)?.0.view);
    }
    Ok(json!({"entries":entries,"next":next,"total":total}))
}

pub(super) fn resolve(
    db: &Connection,
    id: &str,
    version: &str,
    choice: Choice,
) -> Result<(Value, bool)> {
    let tx = db.unchecked_transaction()?;
    let (cursor, packet) = tx.query_row(
        "SELECT cursor,body FROM orbit_open_conflicts WHERE id=?1",
        [id],
        |r| {
            Ok((
                r.get(0)?,
                Packet {
                    id: id.into(),
                    body: r.get(1)?,
                },
            ))
        },
    )?;
    let (inspected, ids) = preview(&tx, packet, cursor)?;
    if inspected.view["version"] != version {
        return Err(InvalidQuery);
    }
    let restore = matches!(choice, Choice::Restore);
    if restore && inspected.edits.is_empty() {
        return Err(InvalidQuery);
    }
    // Claim every step in one server decision. An overlapping choice
    // on any other replica rejects the entire replacement.
    for member in ids {
        tx.prepare_cached("INSERT INTO orbit_resolutions VALUES(?1,?2,?3)")?
            .execute(params![
                member,
                if restore { "restore" } else { "keep" },
                version
            ])?;
    }
    let mut changed = vec![];
    if restore {
        for edit in inspected.edits {
            let spec = edit.spec()?;
            let key = edit.key.to_string();
            spec.write(&tx, &key, &edit.after)?;
            changed.push(spec.invalidation(&key));
        }
        tx.execute(
            "UPDATE col SET mod=max(mod+1,CAST(unixepoch('subsec')*1000 AS INTEGER))",
            [],
        )?;
    }
    journal::capture(&tx)?;
    // The conflict may be much older than the current log position.
    // Stamp these counts with the position read in the SAME transaction.
    // A later upload can clear the decision before the UI gets this reply.
    let counts = status(&tx)?;
    tx.commit()?;
    Ok((
        json!({
            "changed": changed,
            "cursor": counts["cursor"],
            "remaining": counts["conflicts"],
            "pending": counts["pending"]
        }),
        restore,
    ))
}
