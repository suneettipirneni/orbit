//! A confirmation describes the local data the user has seen. A relay
//! can reject stale uploads, but it cannot detect this sequence:
//!
//!   preview A -> download grade B -> submit deletion based on B
//!
//! The deletion would be current on the server. Compare the preview
//! again on the serialized owner just before calling Anki. This works
//! without pairing and never sends note contents through the UI bridge.

use ring::digest::{Context, SHA256};
use rusqlite::{Connection, Result};
use serde::Deserialize;
use serde_json::{json, Value};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum Target {
    Deck,
    Note,
}

// Frame every record separately. A sequence of two short strings must
// never hash like one longer string with the same concatenated bytes.
fn record(hash: &mut Context, bytes: &[u8]) {
    hash.update(&(bytes.len() as u64).to_le_bytes());
    hash.update(bytes);
}

pub(super) fn preview(db: &Connection, target: Target, id: &str) -> Result<Value> {
    let id = id
        .parse::<i64>()
        .map_err(|_| rusqlite::Error::InvalidQuery)?;
    let mut hash = Context::new(&SHA256);
    let mut path = None;
    let mut branch = Vec::new();
    let mut returned = 0;
    let mut deleted = 0;
    let mut lent = 0;
    let mut deleted_notes = 0;
    match target {
        Target::Deck => {
            record(&mut hash, b"deck");
            let name: String =
                db.query_row("SELECT name FROM decks WHERE id=?1", [id], |r| r.get(0))?;
            // Anki stores path components separated by U+001F. Include
            // the boundary so deleting Art never includes Artifacts.
            let mut stmt = db
                .prepare("SELECT id,name FROM decks WHERE id=?1 OR instr(name,?2)=1 ORDER BY id")?;
            let mut rows = stmt.query(rusqlite::params![id, format!("{name}\u{1f}")])?;
            while let Some(row) = rows.next()? {
                let deck: i64 = row.get(0)?;
                branch.push(deck);
                record(&mut hash, &deck.to_le_bytes());
                record(
                    &mut hash,
                    row.get_ref(1)?
                        .as_str()
                        .map_err(|_| rusqlite::Error::InvalidQuery)?
                        .as_bytes(),
                );
            }
            path = Some(name.replace('\u{1f}', "::"));
        }
        Target::Note => {
            record(&mut hash, b"note");
            db.query_row("SELECT 1 FROM notes WHERE id=?1", [id], |_| Ok(()))?;
        }
    }
    record(&mut hash, &id.to_le_bytes());

    // A filtered card lives in did but still belongs to odid. Deleting
    // the temporary deck only returns it. Deleting its home removes it.
    // Include siblings outside the branch because the last surviving
    // sibling determines whether Anki also removes the parent note.
    let scope = if path.is_some() {
        "SELECT nid FROM cards WHERE did IN branch OR odid IN branch"
    } else {
        "SELECT ?1"
    };
    let sql = format!(
        "WITH branch AS (SELECT value FROM json_each(?2))
        SELECT json_array(n.id,n.guid,n.mid,n.tags,n.flds,n.sfld)
        FROM notes n WHERE n.id IN ({scope}) ORDER BY n.id"
    );
    let args = rusqlite::params![id, json!(branch).to_string()];
    let mut notes = db.prepare(&sql)?;
    let mut rows = notes.query(args)?;
    while let Some(row) = rows.next()? {
        record(
            &mut hash,
            row.get_ref(0)?
                .as_str()
                .map_err(|_| rusqlite::Error::InvalidQuery)?
                .as_bytes(),
        );
    }
    let sql = format!(
        "WITH branch AS (SELECT value FROM json_each(?2))
        SELECT did IN branch, coalesce(nullif(odid,0),did) IN branch,
        json_array(id,nid,did,ord,type,queue,due,ivl,reps,lapses,odid,odue,left,factor,data,flags), nid
        FROM cards WHERE nid IN ({scope}) ORDER BY nid,id"
    );
    let mut cards = db.prepare(&sql)?;
    // Read one family of sibling cards at a time. Count the note
    // only if every one of its cards disappears with this branch.
    let mut last_note = None;
    let mut all_removed = false;
    let mut rows = cards.query(args)?;
    while let Some(row) = rows.next()? {
        record(
            &mut hash,
            row.get_ref(2)?
                .as_str()
                .map_err(|_| rusqlite::Error::InvalidQuery)?
                .as_bytes(),
        );
        let nid = row.get::<_, i64>(3)?;
        if last_note != Some(nid) {
            deleted_notes += i64::from(all_removed);
            last_note = Some(nid);
            all_removed = true;
        }
        let present = row.get::<_, bool>(0)?;
        if path.is_none() || row.get::<_, bool>(1)? {
            deleted += 1;
            if path.is_some() && !present {
                lent += 1;
            }
        } else {
            all_removed = false;
            if present {
                returned += 1;
            }
        }
    }
    deleted_notes += i64::from(all_removed);
    Ok(json!({
        "path":path, "deleted":deleted, "returned":returned,
        "lent":lent, "deletedNotes":deleted_notes,
        "revision":hex::encode(hash.finish())
    }))
}
