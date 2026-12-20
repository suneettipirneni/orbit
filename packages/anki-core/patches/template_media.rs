//! Anki copies static files without looking for collisions. That works
//! locally until two disconnected imports each choose "_logo.png".
//!
//!     collect template names -> hash matching archive entries once
//!                                          |
//!     save imported models   <- rewrite from the same map as note fields
//!
//! Keep generated LaTeX and unrecognized assets on Anki's ordinary path.
//! Changing a filename without locating its consumer would break the card.

use super::MediaUseMap;
use crate::import_export::package::media::safe_normalized_file_name;
use crate::prelude::Notetype;
use crate::text::{extract_underscored_css_imports, extract_underscored_references};
use std::collections::HashSet;

// Both passes must visit the same slots. Browser-only formats can point
// to the same resources as the reviewer, even if the card face differs.
fn visit(models: &mut [Notetype], mut apply: impl FnMut(&mut String, fn(&str) -> Vec<&str>)) {
    for model in models.iter_mut() {
        apply(&mut model.config.css, extract_underscored_css_imports);
    }
    faces(models, |face| apply(face, template_paths));
}

// Anki gives us slices into the template. Shorten URL captures in place
// so the existing span writer copies the query and fragment byte for byte.
//
//   src="_helper.js?v=2#boot" -> hash _helper.js -> src="_helper-H.js?v=2#boot"
//
// Sound tags and ordinary quoted strings in scripts are literal names.
// In particular, never split the '#' in a conditional like {{#Back}}.
// Keep this rule aligned with staticMediaReferences in the deck exporter.
fn template_paths(face: &str) -> Vec<&str> {
    extract_underscored_references(face)
        .into_iter()
        .map(|name| {
            if name.contains("{{") || !name.contains(['?', '#']) {
                return name;
            }
            let start = name.as_ptr() as usize - face.as_ptr() as usize;
            let prefix = &face[..start];
            let before = prefix.strip_suffix(['"', '\'']).unwrap_or(prefix);
            let Some(key) = before.trim_end().strip_suffix('=') else {
                return name;
            };
            let attr = key.split_whitespace().next_back().unwrap_or_default();
            if attr.eq_ignore_ascii_case("src") || attr.eq_ignore_ascii_case("data") {
                name.split(['?', '#']).next().unwrap_or(name)
            } else {
                name
            }
        })
        .collect()
}

pub(super) fn faces(models: &mut [Notetype], mut visit: impl FnMut(&mut String)) {
    for model in models {
        for template in &mut model.templates {
            let c = &mut template.config;
            for face in [
                &mut c.q_format,
                &mut c.a_format,
                &mut c.q_format_browser,
                &mut c.a_format_browser,
            ] {
                visit(face);
            }
        }
    }
}

pub(super) fn collect(models: &mut [Notetype]) -> HashSet<String> {
    let mut names = HashSet::new();
    visit(models, |text, extract| {
        for name in extract(text) {
            if let Ok(normalized) = safe_normalized_file_name(name) {
                names.insert(normalized.into_owned());
            }
        }
    });
    names
}

pub(super) fn rewrite(models: &mut [Notetype], media: &mut MediaUseMap) {
    visit(models, |text, extract| {
        let names = extract(text);
        if !names.is_empty() {
            *text = replaced(text, names, media);
        }
    });
}

pub(super) fn rewrite_css(text: &mut String, media: &mut MediaUseMap) {
    *text = replaced(text, extract_underscored_css_imports(text), media);
}

fn replaced(text: &str, names: Vec<&str>, media: &mut MediaUseMap) -> String {
    let mut result = String::new();
    let mut cursor = 0;
    for name in names {
        let Ok(key) = safe_normalized_file_name(name) else {
            continue;
        };
        // Mark the entry used even when it already has a digest.
        // Otherwise an export followed by reimport loses the file.
        let Some(entry) = media.use_entry(&key) else {
            continue;
        };
        // Anki returns ordered regex capture slices of this very
        // string. Preserve every byte outside those ranges, including
        // captions that happen to spell the same filename.
        let start = name.as_ptr() as usize - text.as_ptr() as usize;
        result.push_str(&text[cursor..start]);
        result.push_str(&entry.name);
        cursor = start + name.len();
    }
    result.push_str(&text[cursor..]);
    result
}
