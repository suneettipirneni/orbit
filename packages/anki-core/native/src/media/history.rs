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

pub(super) fn page(store: &Store, before: Option<i64>, filter: Option<&str>) -> Result<Value> {
    // Filter before applying the limit. A note can reference a file that
    // last changed thousands of conflicts ago. The (name, cursor) index
    // lets the editor jump straight to it without draining global history.
    let sql = if filter.is_some() {
        // A normal deletion belongs in the field's version picker.
        // The global inbox remains limited to competing edits. One log
        // position can occur in only one arm of this ordered union.
        "SELECT cursor,name,previous,incoming FROM conflicts
         WHERE cursor < ?1 AND name = ?3
         UNION ALL
         SELECT cursor,name,previous,'' FROM removed_versions
         WHERE cursor < ?1 AND name = ?3 ORDER BY cursor DESC LIMIT ?2"
    } else {
        "SELECT cursor,name,previous,incoming FROM conflicts
         WHERE cursor < ?1 ORDER BY cursor DESC LIMIT ?2"
    };
    let mut query = store.db.prepare(sql)?;
    let end = before.unwrap_or(i64::MAX);
    let limit = (PAGE_SIZE + 1) as i64;
    let mut rows = match filter {
        Some(name) => query.query((end, limit, name))?,
        None => query.query((end, limit))?,
    };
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

// The iOS share sheet needs a file URL. It may hand that URL to another
// process, so never give it the journal's only copy. The native host
// supplies its sandbox cache directory. The UI can select a recorded
// version, but cannot supply a source path or choose what gets overwritten.
//
//   conflict + digest -> private object -> new cache file -> verify -> share
//                                               |              |
//                                               +-- remove on failure
pub(super) fn export(
    store: &Store,
    cursor: i64,
    digest: &str,
    cache: &std::path::Path,
) -> Result<Value> {
    if !cache.symlink_metadata()?.is_dir() {
        return Err("Invalid attachment export.".into());
    }
    let name = recorded_name(store, cursor, digest)?;
    // The original name may come from an untrusted package. Only carry
    // familiar media extensions across the application boundary.
    let suffix = name
        .rsplit_once('.')
        .map(|(_, ext)| ext.to_ascii_lowercase());
    let extension = match suffix.as_deref() {
        Some(
            ext @ ("png" | "jpg" | "jpeg" | "gif" | "webp" | "avif" | "mp3" | "ogg" | "wav" | "m4a"
            | "mp4" | "webm"),
        ) => ext,
        _ => "bin",
    };
    let nonce = hex::encode(super::crypto::random()?);
    let target = cache.join(format!("attachment-{cursor}-{nonce}.{extension}"));
    verified_copy(store, digest, &target)?;
    Ok(json!({"path":target}))
}

pub(super) fn recorded_name(store: &Store, cursor: i64, digest: &str) -> Result<String> {
    if !valid_digest(digest) {
        return Err("Invalid attachment digest.".into());
    }
    let name: String = store.db.query_row(
        "SELECT name FROM conflicts WHERE cursor=?1 AND (previous=?2 OR incoming=?2)
         UNION ALL SELECT name FROM removed_versions WHERE cursor=?1 AND previous=?2",
        (cursor, digest),
        |row| row.get(0),
    )?;
    Ok(name)
}

// The share sheet and the editor both receive independent, verified
// copies. A writable link to the archive itself could destroy history.
pub(super) fn verified_copy(store: &Store, digest: &str, target: &std::path::Path) -> Result<()> {
    use std::fs::{self, File, OpenOptions};
    use std::io::{self, Seek};

    let source = store.private.join(digest);
    if !source.symlink_metadata()?.is_file() {
        return Err("Missing attachment copy.".into());
    }
    let mut input = File::open(source)?;
    let mut options = OpenOptions::new();
    options.create_new(true).read(true).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut output = options.open(target)?;
    // Verify the actual exported bytes, including edits that raced the
    // copy. Both passes use bounded buffers even for a long recording.
    let result = (|| {
        io::copy(&mut input, &mut output)?;
        output.rewind()?;
        if super::capture::hash(&mut output)? != digest {
            return Err("Damaged attachment copy.".into());
        }
        output.sync_all()?;
        Ok(())
    })();
    if result.is_err() {
        drop(output);
        let _ = fs::remove_file(target);
    }
    result
}
