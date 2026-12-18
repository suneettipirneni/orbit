//! A review updates several rows. For a short replay transaction, collect
//! the deck IDs from the rows that will actually be published locally.
//! The native scheduler can then decide whether its queue is independent.
//!
//!   grade A + grade B  -> {deck A, deck B} -> check BOTH against Study
//!   grade A + move     -> unknown          -> rebuild the queue
//!
//! This is only a hint within the collection lock. Never infer independence
//! from wire metadata. A local edit or a rejected grade can make the row on
//! screen different from both sides of the incoming operation.

use serde_json::{json, Value};
use std::collections::BTreeSet;

#[derive(Default)]
pub(super) struct ReviewScope {
    decks: BTreeSet<i64>,
    unknown: bool,
}

impl ReviewScope {
    // Every visible change must be safe to skip. A single unknown
    // packet (for example, an edit to the active deck) rules that out
    // for the whole group, even if later grades are unrelated.
    pub fn include(&mut self, packet: Self) {
        self.unknown |= packet.unknown;
        self.decks.extend(packet.decks);
    }

    pub fn invalidate(&mut self) {
        self.unknown = true;
    }

    pub fn observe(&mut self, table: &str, live: &Value, next: &Value) {
        if self.unknown {
            return;
        }
        // Card columns 1, 2 and 15 are the note, deck and original deck.
        // Exclude moves and filtered cards. For decks, only the counts
        // and modification metadata may change, never the name or kind.
        let deck = match table {
            "cards"
                if live[1] == next[1] && live[2] == next[2] && live[15] == 0 && next[15] == 0 =>
            {
                live[2].as_i64()
            }
            "decks" if live[1] == next[1] && live[5] == next[5] => live[0].as_i64(),
            "revlog" => return,
            _ => None,
        };
        if let Some(id) = deck {
            self.decks.insert(id);
        } else {
            self.invalidate();
        }
    }

    pub fn attach(self, result: &mut Value) {
        if !self.unknown && !self.decks.is_empty() {
            result["reviewDecks"] = json!(self.decks);
        }
    }
}
