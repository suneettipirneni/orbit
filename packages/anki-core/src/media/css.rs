//! A note type can refer to ordinary files as well as Anki's "_static"
//! files. Read CSS tokens so comments, escapes and strings are handled
//! consistently by the save and cleanup paths. Never fetch a URL here.

use cssparser::{ParseError, Parser, ParserInput, Token};

use std::{
    collections::HashSet,
    fs::File,
    io::{ErrorKind, Read},
    path::{Path, PathBuf},
};

// Share imported sheets across rows in one scan only. Confirmation must
// read them again even when the note type itself has not changed.
pub(crate) struct Imports {
    media: PathBuf,
    seen: HashSet<String>,
    remaining: u64,
}

impl Imports {
    pub(crate) fn new(db: &rusqlite::Connection) -> rusqlite::Result<Self> {
        Ok(Self {
            media: Path::new(db.path().ok_or(rusqlite::Error::InvalidQuery)?)
                .with_extension("media"),
            seen: HashSet::new(),
            remaining: 16 * 1024 * 1024,
        })
    }

    // Saves can archive known files. Cleanup requires a complete scan.
    pub(crate) fn visit(&mut self, css: &str, mut found: impl FnMut(&str)) -> bool {
        let mut pending = Vec::new();
        let mut parse = |text: &str, queue: &mut Vec<String>| {
            let mut input = ParserInput::new(text);
            scan(&mut Parser::new(&mut input), 32, &mut |url, import| {
                if let Some(path) = anki::text::orbit_paths::url_path(url) {
                    found(&path);
                    if import && self.seen.insert(path.to_string()) {
                        queue.push(path.into_owned());
                    }
                }
            })
            .is_ok()
        };
        let mut complete = parse(css, &mut pending);
        while let Some(name) = pending.pop() {
            let path = self.media.join(name);
            match path.symlink_metadata() {
                Ok(meta) if meta.is_file() => (),
                // A missing sheet may arrive later through media sync.
                Err(e) if e.kind() == ErrorKind::NotFound => continue,
                _ => return false,
            }
            let mut sheet = String::new();
            let read = File::open(path)
                .and_then(|file| file.take(self.remaining + 1).read_to_string(&mut sheet));
            if read.is_err() || sheet.len() as u64 > self.remaining {
                return false;
            }
            self.remaining -= sheet.len() as u64;
            complete &= parse(&sheet, &mut pending);
        }
        complete
    }
}

fn scan<'i>(
    css: &mut Parser<'i, '_>,
    remaining: usize,
    found: &mut impl FnMut(&str, bool),
) -> Result<(), ParseError<'i, ()>> {
    while !css.is_exhausted() {
        if let Ok(url) = css.try_parse(Parser::expect_url) {
            found(&url, false);
            continue;
        }
        match css.next()? {
            Token::AtKeyword(name) if name.eq_ignore_ascii_case("import") => {
                if let Ok(path) = css.try_parse(Parser::expect_url_or_string) {
                    found(&path, true);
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
