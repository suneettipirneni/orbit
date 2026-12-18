//! An HTML attribute is a URL. An Anki sound tag is a literal filename.
//! Use the same interpretation during save, review, cleanup and import.
//!
//!   HTML src="night%20sky.png?x=1&amp;y=2#top"
//!                  |                    |
//!            night sky.png       kept in the note
//!   [sound:night%20sky.png] -> night%20sky.png
//!
//! Split first so a percent-encoded delimiter stays part of the filename.
//! Never use an encoded slash to escape the flat media directory.

use super::{
    extract_media_refs, percent_decode_str, utf8_percent_encode, MediaRef, FRAGMENT_QUERY_UNION,
};
use std::borrow::Cow;

pub(crate) fn path<'a>(item: &'a MediaRef<'_>) -> Option<Cow<'a, str>> {
    let name = item.fname_decoded.as_ref();
    if !item.full_ref.starts_with('<') || !name.contains(['%', '?', '#']) {
        return None;
    }
    url_path(name)
}

// CSS and HTML use the same flat directory. Keep percent decoding and
// path validation in one place so cleanup agrees with the saved bytes.
pub fn url_path(name: &str) -> Option<Cow<'_, str>> {
    let path = name.split(['?', '#']).next().unwrap_or_default();
    if path.is_empty() || path.starts_with('.') || path.contains(['/', '\\', ':', '\0']) {
        return None;
    }
    // decodeURIComponent in the field editor leaves the original path
    // alone when any escape is malformed. A literal '%' is legal.
    let malformed = path.match_indices('%').any(|(i, _)| {
        !path
            .as_bytes()
            .get(i + 1..i + 3)
            .is_some_and(|pair| pair.iter().all(u8::is_ascii_hexdigit))
    });
    let decoded = if malformed {
        Cow::Borrowed(path)
    } else {
        percent_decode_str(path)
            .decode_utf8()
            .unwrap_or(Cow::Borrowed(path))
    };
    if decoded.starts_with('.') || decoded.contains(['/', '\\', ':', '\0']) {
        return None;
    }
    Some(decoded)
}

pub fn visit(text: &str, mut apply: impl FnMut(&str)) {
    for item in extract_media_refs(text) {
        let path = path(&item);
        apply(path.as_deref().unwrap_or(&item.fname_decoded));
    }
}

pub(crate) fn rewrite(
    text: &str,
    mut rename: impl FnMut(&str) -> Option<String>,
) -> Option<String> {
    rewrite_captures(text, |item| {
        let url = path(item);
        let new = rename(url.as_deref().unwrap_or(&item.fname_decoded))?;
        Some(replacement(item, &new, url.is_some()))
    })
}

// Replace only the captured filename, even if the same text appears in
// an alt attribute or a caption. HTML and sound captures arrive in two
// separate lists, so order by source position before copying spans.
pub(crate) fn rewrite_captures(
    text: &str,
    mut replace: impl FnMut(&MediaRef<'_>) -> Option<String>,
) -> Option<String> {
    let mut refs = extract_media_refs(text);
    refs.sort_unstable_by_key(|item| item.fname.as_ptr());
    let mut result = String::new();
    let mut cursor = 0;
    for item in refs {
        let start = item.fname.as_ptr() as usize - text.as_ptr() as usize;
        if start < cursor {
            continue;
        }
        let Some(new) = replace(&item) else {
            continue;
        };
        result.push_str(&text[cursor..start]);
        result.push_str(&new);
        cursor = start + item.fname.len();
    }
    if cursor == 0 {
        return None;
    }
    result.push_str(&text[cursor..]);
    Some(result)
}

pub(crate) fn replacement(item: &MediaRef<'_>, new: &str, url: bool) -> String {
    if !url {
        return if matches!(item.fname_decoded, Cow::Owned(_)) {
            htmlescape::encode_minimal(new)
        } else {
            new.to_owned()
        };
    }
    // Preserve query and fragment semantics without interpreting them
    // as part of the filesystem path. Escape the complete attribute once.
    let suffix = item
        .fname_decoded
        .find(['?', '#'])
        .map_or("", |i| &item.fname_decoded[i..]);
    const URL_PATH: &super::AsciiSet = &FRAGMENT_QUERY_UNION.add(b'%').add(b'?').add(b'\'');
    let name = utf8_percent_encode(new, URL_PATH).to_string();
    htmlescape::encode_minimal(&(name + suffix))
}
