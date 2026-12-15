//! A conflict is an immutable pair of versions at one position in the
//! attachment log. The working file might have changed again, or even
//! disappeared. It cannot tell us which bytes belonged to this decision.
//!
//!     position 17: mac.png -> hash A
//!     position 18: mac.png -> hash B   conflict records A and B
//!     position 19: mac.png -> deleted  neither copy is lost
//!
//! Page by position instead of offset so a new conflict at the front
//! cannot move an already displayed row onto the next page. An empty
//! digest means a deletion. A zero-byte file has a real SHA-256 digest.

use super::{crypto::valid_digest, state::Store, valid_name, Result};
use serde_json::{json, Value};

const PAGE_SIZE: usize = 20;

pub(super) fn page(store: &Store, before: Option<i64>) -> Result<Value> {
    let mut query = store.db.prepare(
        "SELECT cursor,name,previous,incoming FROM conflicts
         WHERE cursor < ?1 ORDER BY cursor DESC LIMIT ?2",
    )?;
    let mut rows = query.query((before.unwrap_or(i64::MAX), (PAGE_SIZE + 1) as i64))?;
    let mut entries = Vec::new();
    let mut next = None;
    while let Some(row) = rows.next()? {
        if entries.len() == PAGE_SIZE {
            next = entries.last().map(|v: &Value| v["cursor"].clone());
            break;
        }
        let cursor: i64 = row.get(0)?;
        let name: String = row.get(1)?;
        let previous: String = row.get(2)?;
        let incoming: String = row.get(3)?;
        if !valid_name(&name)
            || [&previous, &incoming]
                .iter()
                .any(|s| !s.is_empty() && !valid_digest(s))
        {
            return Err("Invalid attachment history.".into());
        }
        entries.push(json!({
            "cursor":cursor, "name":name,
            "previous":(!previous.is_empty()).then_some(previous),
            "incoming":(!incoming.is_empty()).then_some(incoming)
        }));
    }
    Ok(json!({"entries":entries, "next":next}))
}
