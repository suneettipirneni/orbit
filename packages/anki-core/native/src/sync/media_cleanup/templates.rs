//! CheckMedia looks for file references in note fields. A template can
//! instead supply part of the name, so neither row contains the whole path.
//!
//!   template: <img src="map-{{Front}}.png">  +  field: Earth
//!                       |                              |
//!                       +--------> map-Earth.png <-----+
//!
//! Cleanup cannot render only today's notes. A template in a losing edit
//! can be restored against different values later. Protect every plausible
//! expansion, without executing card scripts or rendering the collection.

use super::{filters, identity, scripts, Candidates};
use anki_proto::notetypes::notetype;
use prost::Message;
use rusqlite::{Connection, Error::InvalidQuery, Result};
use serde_json::Value;

pub(super) fn live(db: &Connection, candidates: &mut Candidates) -> Result<()> {
    let mut query = db.prepare(
        "SELECT 'templates',config FROM templates UNION ALL SELECT 'notetypes',config FROM notetypes"
    )?;
    let mut rows = query.query([])?;
    while let Some(row) = rows.next()? {
        protect(
            row.get_ref(0)?.as_str().map_err(|_| InvalidQuery)?,
            row.get_ref(1)?.as_blob().map_err(|_| InvalidQuery)?,
            candidates,
        )?;
    }
    Ok(())
}

pub(super) fn saved(table: &str, row: &Value, candidates: &mut Candidates) -> Result<()> {
    // The encrypted projection stores the config protobuf as hex.
    // Missing or corrupt bytes cannot establish safe deletion.
    let slot = if table == "notetypes" { 4 } else { 5 };
    let bytes = hex::decode(row[slot].as_str().ok_or(InvalidQuery)?).map_err(|_| InvalidQuery)?;
    protect(table, &bytes, candidates)
}

fn protect(table: &str, bytes: &[u8], candidates: &mut Candidates) -> Result<()> {
    if table == "notetypes" {
        let config = notetype::Config::decode(bytes).map_err(|_| InvalidQuery)?;
        let complete = crate::media::css::visit(&config.css, |name| {
            candidates.files.remove(&identity(name));
        });
        if !complete {
            return Err(InvalidQuery);
        }
        return Ok(());
    }
    let config = notetype::template::Config::decode(bytes).map_err(|_| InvalidQuery)?;
    for face in [
        config.q_format,
        config.a_format,
        config.q_format_browser,
        config.a_format_browser,
    ] {
        // A replacement can supply a tag name, event attribute or URL
        // scheme. Mask spaces and filter syntax before tokenization.
        // A literal '{' cannot start a tag, so give a leading replacement
        // a letter. The marker remains visible to the script detector.
        //
        //   <{{text:Tag Name}}> -> <{{}}> -> <x{{}}>
        //
        // Scan the original too. A malformed replacement must never
        // conceal an otherwise recognizable script.
        let Some(masked) = filters::mask_fields(&face) else {
            candidates.hold_for_script();
            return Ok(());
        };
        if scripts::template(&face)
            || (masked.contains("{{}}") && scripts::template(&masked.replace("<{{}}", "<x{{}}")))
        {
            candidates.hold_for_script();
            return Ok(());
        }
        anki::text::orbit_paths::visit(&masked, |name| {
            let Some((prefix, rest)) = name.split_once("{{") else {
                candidates.files.remove(&identity(name));
                return;
            };
            // Ignore everything between the first and last substitution.
            // Filters, optional sections and empty fields can all change
            // the middle. With no fixed edges any file could be needed.
            let suffix = rest.rsplit_once("}}").map_or("", |(_, tail)| tail);
            candidates
                .files
                .retain(|file| !possible(file, prefix, suffix));
        });
    }
    Ok(())
}

fn possible(name: &str, prefix: &str, suffix: &str) -> bool {
    // Case folding and Unicode composition can change the byte length
    // at either boundary. When slicing would be ambiguous, err on the
    // side of keeping a file. A plain extension still narrows the set.
    if !name.is_ascii() || !prefix.is_ascii() || !suffix.is_ascii() {
        return match (name.rsplit_once('.'), suffix.rsplit_once('.')) {
            (Some((_, a)), Some((_, b))) => identity(a) == identity(b),
            _ => true,
        };
    }
    name.get(..prefix.len())
        .is_some_and(|s| s.eq_ignore_ascii_case(prefix))
        && name
            .get(name.len().saturating_sub(suffix.len())..)
            .is_some_and(|s| s.eq_ignore_ascii_case(suffix))
}
