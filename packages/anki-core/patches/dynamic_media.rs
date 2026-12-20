//! A different digest on each file would make the template impossible to
//! render. Bind one filename prefix to the whole set shipped by the deck.
//!
//!   _map-{{Back}}.png       -> _orbit-<digest>_map-{{Back}}.png
//!        Earth, Mars                          Earth, Mars
//!   _map-Earth.png          -> _orbit-<digest>_map-Earth.png
//!   _map-Mars.png           -> _orbit-<digest>_map-Mars.png
//!
//! Keep the leading underscore for Anki's static media convention. Never
//! change note text, execute scripts or enumerate files on the receiving Mac.

use super::*;
use crate::import_export::package::media::safe_normalized_file_name;
use crate::text::extract_media_refs;
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

// The shared prefix belongs before the first field. Keep every field
// and separator intact so Anki can still substitute them at review time.
//
//   _map-{{Country}}-{{text:City}}-small.png
//   ^^^^^                               ^^^^
//   prefix                              extension
//
// Conditional branches change the middle of the path. The importer
// preserves both branches verbatim and only moves the fixed prefix.
// Require sections to balance inside the filename itself. Otherwise a
// branch could also remove the extension or change the surrounding tag.
fn pattern(name: &str) -> Option<(&str, &str)> {
    use crate::template::{tokens, Token};

    let (prefix, _) = name.split_once("{{")?;
    let (_, extension) = name.rsplit_once('.')?;
    if !prefix.starts_with('_')
        || prefix.len() < 2
        || extension.is_empty()
        || extension.eq_ignore_ascii_case("css")
        || !extension.bytes().all(|b| b.is_ascii_alphanumeric())
    {
        return None;
    }
    let mut sections = Vec::new();
    for token in tokens(name) {
        match token.ok()? {
            Token::Text(text)
                if text
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"_.-".contains(&b)) => {}
            Token::OpenConditional(key) | Token::OpenNegated(key) => sections.push(key),
            Token::CloseConditional(key) if sections.pop() == Some(key) => {}
            Token::Replacement(field) => {
                let key = field.strip_prefix("text:").unwrap_or(field);
                if key.is_empty() || key.contains([':', '{', '}', '#', '^', '/']) {
                    return None;
                }
            }
            _ => return None,
        }
    }
    sections
        .is_empty()
        .then_some((prefix, &name[name.len() - extension.len() - 1..]))
}

// Re-exporting the same group must not append a new prefix each time.
// The digest is always recomputed from decoded bytes, never trusted.
fn original(name: &str) -> &str {
    if let Some(rest) = name.strip_prefix("_orbit-") {
        if rest.as_bytes().get(32) == Some(&b'_')
            && rest.as_bytes()[..32].iter().all(u8::is_ascii_hexdigit)
        {
            return &rest[32..];
        }
    }
    name
}

pub(super) fn prepare(
    files: Vec<SafeMediaEntry>,
    models: &mut [Notetype],
    archive: &mut ZipArchive<File>,
    folder: &Path,
    compressed: bool,
    media: &mut MediaUseMap,
) -> Result<Vec<SafeMediaEntry>> {
    let mut patterns = BTreeSet::new();
    orbit_templates::faces(models, |face| {
        for item in extract_media_refs(face) {
            if let Some((prefix, suffix)) = pattern(item.fname) {
                patterns.insert((suffix.to_owned(), prefix.to_owned()));
            }
        }
    });
    if patterns.is_empty() {
        return Ok(files);
    }
    let mut entries = BTreeMap::new();
    for file in files {
        if entries.insert(file.name.clone(), file).is_some() {
            invalid_input!("Duplicate media filename in deck");
        }
    }
    let mut prefixes = HashMap::new();
    // Sorting by extension then prefix puts "_map" before "_map-".
    // If both can address the same file they must share one marker.
    // All descendants of a prefix are contiguous in this ordering.
    let mut parent: Option<(String, String, String)> = None;
    for (suffix, prefix) in patterns {
        if let Some((root, ext, marker)) = &parent {
            if suffix == *ext && prefix.starts_with(root) {
                prefixes.insert((prefix, suffix), marker.clone());
                continue;
            }
        }
        // Range scans keep unrelated photos out of this group's hash.
        // Sort by filename so legacy and compressed archives agree even
        // when their ZIP members were written in a different order.
        let names: Vec<_> = entries
            .range(prefix.clone()..)
            .take_while(|(name, _)| name.starts_with(&prefix))
            .filter(|(name, _)| name.ends_with(&suffix))
            .map(|(name, _)| name.clone())
            .collect();
        if names.is_empty() {
            continue;
        }
        let files = names.into_iter().filter_map(|name| entries.remove(&name));
        let marker = bind_group(files, archive, folder, compressed, media)?;
        parent = Some((prefix.clone(), suffix.clone(), marker.clone()));
        prefixes.insert((prefix, suffix), marker);
    }
    orbit_templates::faces(models, |face| {
        // The # in {{#City}} opens a section. Treating this capture as
        // an already-rendered URL would truncate it at a fictitious
        // fragment. Prefix exactly the same raw span we inspected above.
        if let Some(updated) = crate::text::orbit_paths::rewrite_captures(face, |item| {
            let name = item.fname;
            let (prefix, suffix) = pattern(name)?;
            let marker = prefixes.get(&(prefix.to_owned(), suffix.to_owned()))?;
            Some(format!("{marker}{}", original(name)))
        }) {
            *face = updated;
        }
    });
    let mut rest: Vec<_> = entries.into_values().collect();
    rest.sort_unstable_by_key(|entry| entry.index);
    Ok(rest)
}

fn bind_group(
    files: impl Iterator<Item = SafeMediaEntry>,
    archive: &mut ZipArchive<File>,
    folder: &Path,
    compressed: bool,
    media: &mut MediaUseMap,
) -> Result<String> {
    let mut hash = Sha256::new();
    let mut members = vec![];
    for entry in files {
        let digest = orbit_media::entry_digest(&entry, archive, compressed)?;
        hash.update(original(&entry.name).as_bytes());
        hash.update([0]);
        hash.update(digest.as_bytes());
        members.push((entry, digest));
    }
    let marker = format!("_orbit-{}", &hex::encode(hash.finalize())[..32]);
    for (mut entry, digest) in members {
        let target = format!("{marker}{}", original(&entry.name));
        // Truncating any member would break the substitution.
        if safe_normalized_file_name(&target)? != target {
            invalid_input!("Generated template filename is too long or invalid");
        }
        let old = orbit_media::install_as(&mut entry, folder, &digest, target)?;
        media.add_checked(&old, entry);
        media.use_entry(&old);
    }
    Ok(marker)
}
