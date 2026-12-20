//! A rejected note can outlive the layout in which it was written.
//! Store a small, encrypted legend for the comparison screen. Without it
//! the name of today's slot 0 could be attached to yesterday's answer.
//!
//! ```text
//! authenticated header       | encrypted bytes
//! layout guard + field keys  | L[["Front",23],["Back",51]]\n[...changes...]
//! ```
//!
//! The IDs are Anki's optional field IDs. Only the owner sees these
//! names. They are display data, never SQL identifiers or permission
//! to restore an obsolete layout. Large imports share a guard per type
//! and do not repeat labels for every note.

use super::rows::Change;
use anki_proto::notetypes::notetype::field::Config;
use prost::Message;
use rusqlite::{Connection, Error::InvalidQuery, Result};

pub(super) type Labels = Vec<(String, Option<i64>)>;

pub(super) fn read(db: &Connection, model: i64) -> Result<Labels> {
    let mut stmt =
        db.prepare_cached("SELECT name,config FROM fields WHERE ntid=?1 ORDER BY ord")?;
    let rows = stmt.query_map([model], |row| {
        let bytes: Vec<u8> = row.get(1)?;
        let config = Config::decode(bytes.as_slice()).map_err(|_| InvalidQuery)?;
        Ok((row.get(0)?, config.id))
    })?;
    rows.collect()
}

pub(super) fn encode(db: &Connection, changes: &[Change], bytes: &mut Vec<u8>) -> Result<()> {
    let mut notes = changes.iter().filter(|c| c.table == "notes");
    let labels = match (notes.next(), notes.next()) {
        (Some(note), None) if note.after.is_array() => {
            read(db, note.after[2].as_i64().ok_or(InvalidQuery)?)?
        }
        _ => vec![],
    };
    bytes.push(b'L');
    serde_json::to_writer(&mut *bytes, &labels).map_err(|_| InvalidQuery)?;
    // JSON escapes line breaks inside every string. The literal newline
    // is therefore unambiguous even if a field name contains one.
    bytes.push(b'\n');
    Ok(())
}

pub(super) fn decode(bytes: &[u8], guarded: bool) -> Result<(Labels, &[u8])> {
    if !guarded {
        return Ok((vec![], bytes));
    }
    let data = bytes.strip_prefix(b"L").ok_or(InvalidQuery)?;
    let end = data
        .iter()
        .position(|&byte| byte == b'\n')
        .ok_or(InvalidQuery)?;
    let labels = serde_json::from_slice(&data[..end]).map_err(|_| InvalidQuery)?;
    Ok((labels, &data[end + 1..]))
}
