//! A note type can refer to ordinary files as well as Anki's "_static"
//! files. Read CSS tokens so comments, escapes and strings are handled
//! consistently by the save and cleanup paths. Never fetch a URL here.

use cssparser::{ParseError, Parser, ParserInput, Token};

// A deeply nested stylesheet must not exhaust the native stack. Saves
// can still archive known files. Cleanup needs a complete scan before
// it can conclude that any other file is safe to remove.
pub(crate) fn visit(css: &str, mut found: impl FnMut(&str)) -> bool {
    let mut input = ParserInput::new(css);
    scan(&mut Parser::new(&mut input), 32, &mut |url| {
        if let Some(path) = anki::text::orbit_paths::url_path(url) {
            found(&path);
        }
    })
    .is_ok()
}

fn scan<'i>(
    css: &mut Parser<'i, '_>,
    remaining: usize,
    found: &mut impl FnMut(&str),
) -> Result<(), ParseError<'i, ()>> {
    while !css.is_exhausted() {
        if let Ok(url) = css.try_parse(Parser::expect_url) {
            found(&url);
            continue;
        }
        match css.next()? {
            Token::AtKeyword(name) if name.eq_ignore_ascii_case("import") => {
                if let Ok(path) = css.try_parse(Parser::expect_string_cloned) {
                    found(&path);
                }
            }
            // Rules and functions can nest, e.g. @media { .card { ... } }.
            Token::CurlyBracketBlock | Token::Function(_) | Token::ParenthesisBlock => {
                if remaining == 0 {
                    return Err(css.new_custom_error(()));
                }
                css.parse_nested_block(|inner| scan(inner, remaining - 1, found))?;
            }
            _ => {}
        }
    }
    Ok(())
}
