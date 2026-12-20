//! Static equivalents for templates that build the entire prompt in JavaScript.
//! Only the study host (phone, widget and watch) needs these. Never rewrite
//! saved templates or enable imported code in the native viewers.
use regex::{Captures, Regex};
use std::sync::LazyLock;

static SCRIPT: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)<script\b[^>]*>.*?</script>").unwrap());
static CONTROLS: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(concat!(
        r#"(?s)<input type="range"[^>]*id="myRange"[^>]*>"#,
        r#"|<button id="(?:toggle|io-revl-btn)"[^>]*>.*?</button>"#,
        r#"|<a [^>]*><img style="display:\s*none" id="(?:kofi|like)"[^>]*></a>"#
    ))
    .unwrap()
});

pub(super) fn prepare(front: String, back: String) -> (String, String) {
    // Mark only the slider template family we can render statically. Other
    // custom cards keep their own layout, including their authored colors.
    let slider = front.contains(r#"class="slidecontainer""#)
        && front.contains(r#"id="myRange""#)
        && front.contains("slider.oninput")
        && front.contains("querySelector('.card')");
    let present = |question: String, answer: String| {
        if !slider || question.contains("<script") || answer.contains("<script") {
            return (question, answer);
        }
        (
            format!(r#"<div data-orbit-study="question">{question}</div>"#),
            format!(r#"<div data-orbit-study="answer">{answer}</div>"#),
        )
    };
    if front.contains(r#"id="cloze-js-rendered""#) {
        if let Some(pair) = overlapping(&front, &back) {
            return present(pair.0, pair.1);
        }
    }
    let enhanced = front.contains(r#"id="io-overlay""#) && front.contains(r#"id="io-original""#);
    let canvas =
        front.contains(r#"id="image-occlusion-canvas""#) && front.contains(r#"data-shape="rect""#);
    if !(enhanced || canvas || slider) {
        return (front, back);
    }
    let render = |html: &str| {
        let clean = CONTROLS.replace_all(html, "");
        let clean = SCRIPT.replace_all(&clean, "");
        let clean = clean.replace(
            r#"<div id="tags-container">"#,
            r#"<div id="tags-container" style="position:static;margin:1em 0;font-size:0.7em">"#,
        );
        if enhanced {
            // Let the mask size the wrapper. A missing mask must never
            // leave the original visible underneath an empty overlay.
            format!(
                r#"<style>
#io-wrapper {{overflow:hidden}}
#io-wrapper #io-overlay {{position:relative;line-height:0;font-size:0}}
#io-wrapper #io-original {{position:absolute;inset:0;visibility:visible}}
#io-wrapper img {{display:block;margin:auto;width:100%;height:auto;max-height:none}}
#io-wrapper #io-original img {{height:100%;object-fit:fill}}
</style>{clean}"#
            )
        } else if canvas {
            rectangles(&clean).unwrap_or_else(|| html.to_string())
        } else {
            clean
        }
    };
    present(render(&front), render(&back))
}

static ORDINAL: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"class="cloze" data-cloze="[^"]*" data-ordinal="(\d+)""#).unwrap()
});
static CLOZE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?s)\{\{c(\d+)::(.*?)\}\}").unwrap());
static GROUP: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?s)\[\[r\d*::(.*?)\]\]").unwrap());

fn overlapping(front: &str, back: &str) -> Option<(String, String)> {
    let (_, fields) = front.split_once(r#"<div id="cloze-original" hidden="">"#)?;
    let (original, rendered) = fields.split_once("</div>\n<div id=\"cloze-anki-rendered\"")?;
    let ordinal = ORDINAL.captures(rendered)?;
    let active = &ordinal[1];
    let subjects = rendered
        .split_once(r#"id="cloze-subjects" hidden="">"#)
        .and_then(|(_, value)| value.split_once("</div>"))
        .map(|(value, _)| value)
        .unwrap_or_default()
        .split([',', ' ', '|', '.'])
        .collect::<Vec<_>>();
    let (_, extra) = back.split_once(r#"<span id="showAllClozesButton""#)?;
    let (_, extra) = extra.split_once("</span>")?;
    let extra = extra.split("<!-- show all clozes button -->").next()?;
    // Empty numbered clozes request an additional card testing every blank.
    let all = CLOZE
        .captures_iter(original)
        .any(|c| &c[1] == active && matches!(&c[2], "" | "ask-all"));
    // Keep the same source order on both sides, including direct answer previews.
    let prompt = GROUP.replace_all(original, "$1");
    let side = |answer: bool| {
        CLOZE
            .replace_all(&prompt, |c: &Captures| {
                let (word, hint) = c[2].split_once("::").unwrap_or((&c[2], "..."));
                if matches!(word, "" | "ask-all") {
                    return String::new();
                }
                if &c[1] != active && (!all || subjects.contains(&&c[1])) {
                    return word.to_owned();
                }
                if answer {
                    format!(r#"<span class="cloze">{word}</span>"#)
                } else {
                    format!(r#"<span class="cloze">[{hint}]</span>"#)
                }
            })
            .into_owned()
    };
    Some((
        side(false),
        format!("{}<br>{}", side(true), SCRIPT.replace_all(extra, "")),
    ))
}

// Normalized rectangular masks need no canvas or image dimensions. Position
// them against the displayed image so resizing keeps them aligned.
fn rectangles(html: &str) -> Option<String> {
    let (header, rest) = html.split_once(r#"<div style="display: none">"#)?;
    let (shapes, rest) = rest.split_once(r#"<div id="image-occlusion-container""#)?;
    let (style, rest) = rest.split_once('>')?;
    let (image, rest) = rest.split_once(r#"<canvas id="image-occlusion-canvas"></canvas>"#)?;
    let mut masks = String::new();
    let mut active = false;
    for shape in shapes.split("<div ").skip(1) {
        let attr = |name: &str| {
            shape
                .split_once(&format!("{name}=\""))?
                .1
                .split_once('"')
                .map(|p| p.0)
        };
        let Some(kind) = attr("class") else { continue };
        if attr("data-shape")? != "rect" || attr("data-angle").is_some() {
            return None;
        }
        let color = match kind {
            "cloze-inactive" if attr("data-occludeInactive") != Some("1") => continue,
            "cloze-inactive" => "#ffeba2",
            "cloze-highlight" => {
                active = true;
                "#6c94"
            }
            "cloze" => {
                active = true;
                "#ff8e8e"
            }
            _ => return None,
        };
        let percent = |key: &str| {
            // Some exports abbreviate 0.000 as a single decimal point.
            let value = match attr(key)? {
                "." => 0.,
                s => s.parse::<f64>().ok()?,
            };
            (0.0..=1.0).contains(&value).then_some(value * 100.)
        };
        let (x, y, w, h) = (
            percent("data-left")?,
            percent("data-top")?,
            percent("data-width")?,
            percent("data-height")?,
        );
        if w == 0. || h == 0. {
            return None;
        }
        masks.push_str(&format!(r#"<span style="position:absolute;left:{x}%;top:{y}%;width:{w}%;height:{h}%;background:{color};outline:1px solid #333"></span>"#));
    }
    if !active {
        return None;
    }
    Some(format!(
        r#"{header}<style>
#image-occlusion-container {{position:relative;margin:auto}}
#image-occlusion-container img {{display:block;width:100%;max-width:none;max-height:none}}
</style><div id="image-occlusion-container"{style}>{image}{masks}{rest}"#
    ))
}
