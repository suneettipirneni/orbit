//! Wire representation of a single grade or undo, inside the authenticated
//! envelope. Keep both schedule rows and all counter bytes so replay and
//! conflict recovery never have to infer them from the receiving replica.
//! The schema is fixed for the RP marker. Extend it under a new marker.
//!
//! Think of this as a shorter spelling of a regular collection edit.
//! It is safe only if decoding gives exactly the same ordered changes.
//!
//! ```text
//! grade  -> add history -> adjust decks -> update card
//! undo   -> update card -> adjust decks -> remove history
//! ```
//!
//! A grade may also bury siblings or mark a note as a leech. Use the full
//! format whenever the short form cannot represent every side effect. A
//! partially reconstructed grade would make a later undo unsafe.

use super::rows::Change;
use prost::Message;
use rusqlite::{Error::InvalidQuery, Result};
use serde_json::{json, Value};
use std::collections::BTreeSet;

// Keep the special case bounded. Large custom data, deck references,
// sibling burials and other compound writes use the general row format.
const MAX_BYTES: usize = 4096;
const MAX_DECKS: usize = 32;

#[derive(Clone, PartialEq, Message)]
struct Review {
    #[prost(bool, tag = "1")]
    undo: bool,
    #[prost(sint64, repeated, tag = "2")]
    history: Vec<i64>,
    // Schema 18 cards columns 0..16. Column 17 is opaque text.
    #[prost(sint64, repeated, tag = "3")]
    before: Vec<i64>,
    #[prost(sint64, repeated, tag = "4")]
    after: Vec<i64>,
    #[prost(string, tag = "5")]
    before_data: String,
    #[prost(string, tag = "6")]
    after_data: String,
    #[prost(message, repeated, tag = "7")]
    decks: Vec<Deck>,
}

#[derive(Clone, PartialEq, Message)]
struct Deck {
    // id, before mtime/usn, after mtime/usn
    #[prost(sint64, repeated, tag = "1")]
    numbers: Vec<i64>,
    #[prost(string, tag = "2")]
    name: String,
    #[prost(bytes, tag = "3")]
    kind: Vec<u8>,
    #[prost(bytes, tag = "4")]
    before: Vec<u8>,
    #[prost(bytes, tag = "5")]
    after: Vec<u8>,
}

// SQLite hex() is uppercase. Fall back if decoding would lose spelling.
fn blob(value: &Value) -> Option<Vec<u8>> {
    let hex = value.as_str()?;
    if hex.len() > MAX_BYTES * 2 || hex.bytes().any(|b| b.is_ascii_lowercase()) {
        return None;
    }
    hex::decode(hex).ok()
}

fn text(value: &Value) -> Option<String> {
    let s = value.as_str()?;
    (s.len() <= MAX_BYTES).then(|| s.to_owned())
}

impl Deck {
    fn pack(change: &Change) -> Option<Self> {
        let (a, b) = (&change.before, &change.after);
        if change.table != "decks" || a[1] != b[1] || a[5] != b[5] {
            return None;
        }
        Some(Self {
            numbers: vec![
                a[0].as_i64()?,
                a[2].as_i64()?,
                a[3].as_i64()?,
                b[2].as_i64()?,
                b[3].as_i64()?,
            ],
            name: text(&a[1])?,
            kind: blob(&a[5])?,
            before: blob(&a[4])?,
            after: blob(&b[4])?,
        })
    }

    fn expand(self, seen: &mut BTreeSet<i64>) -> Result<Change> {
        let [id, old_time, old_usn, new_time, new_usn] = self.numbers.as_slice() else {
            return Err(InvalidQuery);
        };
        if !seen.insert(*id) {
            return Err(InvalidQuery);
        }
        let kind = hex::encode_upper(self.kind);
        Ok(Change {
            table: "decks".into(),
            key: json!([id]),
            before: json!([
                id,
                self.name,
                old_time,
                old_usn,
                hex::encode_upper(self.before),
                kind
            ]),
            after: json!([
                id,
                self.name,
                new_time,
                new_usn,
                hex::encode_upper(self.after),
                kind
            ]),
        })
    }
}

fn numbers(row: &Value, count: usize) -> Option<Vec<i64>> {
    row.as_array()?
        .get(..count)?
        .iter()
        .map(Value::as_i64)
        .collect()
}

// The journal records a grade in log/decks/card order and an undo in
// reverse. Preserve the exact order, including nested deck updates.
pub(super) fn encode(changes: &[Change]) -> Option<Vec<u8>> {
    let [first, decks @ .., last] = changes else {
        return None;
    };
    if !(1..=MAX_DECKS).contains(&decks.len()) {
        return None;
    }
    let undo = first.table == "cards";
    let (card, log) = if undo { (first, last) } else { (last, first) };
    if card.table != "cards" || log.table != "revlog" || log.after.is_null() != undo {
        return None;
    }
    let mut seen = BTreeSet::new();
    let decks = decks
        .iter()
        .map(|c| {
            let deck = Deck::pack(c)?;
            seen.insert(deck.numbers[0]).then_some(deck)
        })
        .collect::<Option<Vec<_>>>()?;
    let message = Review {
        undo,
        history: numbers(if undo { &log.before } else { &log.after }, 9)?,
        before: numbers(&card.before, 17)?,
        after: numbers(&card.after, 17)?,
        before_data: text(&card.before[17])?,
        after_data: text(&card.after[17])?,
        decks,
    };
    (message.encoded_len() <= MAX_BYTES).then(|| message.encode_to_vec())
}

fn card_row(values: Vec<i64>, data: String) -> Value {
    Value::Array(
        values
            .into_iter()
            .map(Value::from)
            .chain([Value::String(data)])
            .collect(),
    )
}

pub(super) fn decode(data: &[u8]) -> Result<Vec<Change>> {
    if data.len() > MAX_BYTES {
        return Err(InvalidQuery);
    }
    let msg = Review::decode(data).map_err(|_| InvalidQuery)?;
    // Reject missing columns, unknown fields and duplicate encodings.
    // A future writer must not silently drop changes on an older reader.
    if msg.history.len() != 9
        || msg.before.len() != 17
        || msg.after.len() != 17
        || msg.before[0] != msg.after[0]
        || msg.history[1] != msg.before[0]
        || !(1..=MAX_DECKS).contains(&msg.decks.len())
        || msg.encode_to_vec() != data
    {
        return Err(InvalidQuery);
    }
    let card = Change {
        table: "cards".into(),
        key: json!([msg.before[0]]),
        before: card_row(msg.before, msg.before_data),
        after: card_row(msg.after, msg.after_data),
    };
    let mut log = Change {
        table: "revlog".into(),
        key: json!([msg.history[0]]),
        before: Value::Null,
        after: json!(msg.history),
    };
    if msg.undo {
        std::mem::swap(&mut log.before, &mut log.after);
    }
    let (first, last) = if msg.undo { (card, log) } else { (log, card) };
    let mut rows = Vec::with_capacity(msg.decks.len() + 2);
    rows.push(first);
    let mut seen = BTreeSet::new();
    for deck in msg.decks {
        rows.push(deck.expand(&mut seen)?);
    }
    rows.push(last);
    Ok(rows)
}
