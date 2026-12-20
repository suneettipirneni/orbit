//! An add-on can generate an entire media tag from an ordinary field.
//! Neither scanning note HTML nor matching filename prefixes can see it.
//!
//!   {{audio:Front}} + Earth -> add-on -> [sound:voice.mp3]
//!
//! A peer or a restored edit may use an add-on absent from this device.
//! Inspect all branches without running filters or guessing field values.

use anki::template::{tokens, Token};

// The URL parser rejects colons and slashes to keep paths inside the
// media directory. In a filter or closing section these are syntax.
// Use the same placeholder for both generations of Anki templates.
//
//   night%20{{text:Front}}.png -> night%20{{}}.png
//   night%20<%text:Front%>.png -> night%20{{}}.png
//
// None means that the expansion could generate arbitrary markup. The
// caller must retain every candidate rather than scanning a partial URL.
pub(super) fn mask_fields(face: &str) -> Option<String> {
    let mut masked = String::with_capacity(face.len());
    for token in tokens(face) {
        match token.ok()? {
            Token::Text(text) => masked.push_str(text),
            Token::Comment(text) => {
                masked.push_str("<!--");
                masked.push_str(text);
                masked.push_str("-->");
            }
            Token::Replacement(expression) => {
                // Anki reads right to left. The last component names the
                // field, and every earlier component is a potential filter.
                if !expression.rsplit(':').skip(1).all(builtin) {
                    return None;
                }
                masked.push_str("{{}}");
            }
            Token::OpenConditional(_) | Token::OpenNegated(_) | Token::CloseConditional(_) => {
                masked.push_str("{{}}");
            }
        }
    }
    Some(masked)
}

// Match the pinned rslib template_filters::apply_filter spellings exactly.
// Unknown names hold cleanup until reviewed. Trimming or case folding here
// would mistake an add-on for a built-in. An empty filter is a no-op.
fn builtin(name: &str) -> bool {
    matches!(
        name,
        "" | "text"
            | "furigana"
            | "kanji"
            | "kana"
            | "type"
            | "type-cloze"
            | "type-nc"
            | "hint"
            | "cloze"
            | "cloze-only"
    ) || name.starts_with("tts ")
}
