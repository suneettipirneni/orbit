//! Browser selections start with local row IDs. Saved sets travel between
//! devices, so their references must survive different local ID assignments.
//!
//!     local ID ------------------> card -> home deck
//!     portable GUID -> note -> ordinal ^
//!
//! Neither lookup needs pairing or a sync database. Keep duplicate matches
//! visible so a patch preview can flag ambiguity instead of editing whichever
//! copy of an imported note happened to be returned first.

use super::Card;
use rusqlite::{Connection, Error::InvalidQuery, Result};
use serde_json::{json, Value};
use std::collections::HashSet;

pub(in crate::sync) fn cards(
    db: &Connection,
    ids: Option<Vec<String>>,
    refs: Option<Vec<Card>>,
) -> Result<Value> {
    // Local IDs use the card primary key. Portable GUIDs may have no index
    // in Anki, so filter notes before probing ix_cards_nid for siblings.
    // CROSS JOIN fixes that loop order even without SQLite statistics.
    let (column, values, requested) = match (ids, refs) {
        (Some(ids), None) => ("c.id", json!(ids), None),
        (None, Some(refs)) => {
            let guids: HashSet<_> = refs.iter().map(|r| &r.note_guid).collect();
            (
                "n.guid",
                json!(guids),
                Some(refs.into_iter().collect::<HashSet<_>>()),
            )
        }
        _ => return Err(InvalidQuery),
    };
    let source = if requested.is_some() {
        "notes n CROSS JOIN cards c"
    } else {
        "cards c JOIN notes n"
    };
    let mut stmt = db.prepare_cached(&format!(
        "SELECT n.guid,c.ord,c.id,c.queue,substr(n.sfld,1,240),coalesce(d.name,'')
         FROM {source} ON c.nid=n.id
         LEFT JOIN decks d ON d.id=coalesce(nullif(c.odid,0),c.did)
         WHERE {column} IN (SELECT value FROM json_each(?))"
    ))?;
    let mut rows = stmt.query([values.to_string()])?;
    let mut cards = Vec::new();
    while let Some(row) = rows.next()? {
        let card = Card {
            note_guid: row.get(0)?,
            card_ord: row.get(1)?,
        };
        // A single note can generate several siblings. A GUID match alone
        // must never add those siblings to a saved selection.
        if requested.as_ref().is_some_and(|refs| !refs.contains(&card)) {
            continue;
        }
        cards.push(json!({
            "ref": card,
            "id": row.get::<_, i64>(2)?.to_string(),
            "suspended": row.get::<_, i64>(3)? == -1,
            "title": row.get::<_, String>(4)?,
            "deck": row.get::<_, String>(5)?.replace('\x1f', "::"),
        }));
    }
    Ok(json!({"cards": cards}))
}
