//! A script can build a filename from a field, the date or even the
//! student's last answer. Observing one execution would prove nothing
//! about the next one. Read markup only, without a browser or JS runtime.
//!
//!   card HTML -> HTML tokens -> custom script or handler? -> keep all
//!                    |
//!                    +-> plain text / escaped example -> continue scan

use html5ever::tokenizer::{BufferQueue, StartTag, Token, TokenSink, TokenSinkResult, Tokenizer};
use std::cell::Cell;

// Stock image occlusion ships in every new collection. Its setup paints
// the image supplied by the Image field. Recognize only that fixed block
// from Anki 26.09.4, allowing translated plain text in its error message.
// Never exempt an entire note type, or even the rest of this same face.
const SETUP: &str = r#"<script>
try {
    anki.imageOcclusion.setup();
} catch (exc) {
    document.getElementById("err").innerHTML = `"#;
const END: &str = r#"<br><br>${exc}`;
}
</script>"#;

pub(super) fn template(face: &str) -> bool {
    if let Some((before, tail)) = face.split_once(SETUP) {
        if let Some((message, after)) = tail.split_once(END) {
            if !message.contains(['<', '>', '`', '$', '\\', '{', '}']) {
                return scripted(before) || scripted(after);
            }
        }
    }
    scripted(face)
}

// Parse each field separately. An unmatched quote or comment in one
// field must never swallow a script in a different field.
pub(super) fn fields(row: &str) -> bool {
    row.split('\x1f').any(scripted)
}

fn scripted(markup: &str) -> bool {
    if !markup.contains('<') {
        return false;
    }
    let input = BufferQueue::default();
    input.push_back(markup.into());
    let tokenizer = Tokenizer::new(Detector::default(), Default::default());
    let _ = tokenizer.feed(&input);
    tokenizer.end();
    tokenizer.sink.found.get()
}

#[derive(Default)]
struct Detector {
    found: Cell<bool>,
}

impl TokenSink for Detector {
    type Handle = ();

    fn process_token(&self, token: Token, _: u64) -> TokenSinkResult<()> {
        if let Token::TagToken(tag) = token {
            // The tokenizer handles mixed case and character references.
            // Include inline events and embedded documents, which can
            // load media even when no script element appears in the face.
            if tag.kind == StartTag
                && (tag.name.as_ref() == "script"
                    || tag.attrs.iter().any(|attr| {
                        let key = attr.name.local.as_ref();
                        key.starts_with("on")
                            || key == "srcdoc"
                            || attr
                                .value
                                .trim_start()
                                .get(..11)
                                .is_some_and(|v| v.eq_ignore_ascii_case("javascript:"))
                    }))
            {
                self.found.set(true);
            }
        }
        TokenSinkResult::Continue
    }
}
