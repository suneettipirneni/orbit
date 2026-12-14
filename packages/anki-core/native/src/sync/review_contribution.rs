//! Only the revlog row and four daily counters per deck are needed to
//! withdraw a queued grade. Never copy a deck description, add-on data,
//! card content or a leech-tagged note into the local rollback record.
//!
//! A contribution is the part of today's total attributable to one grade.
//! If a queued grade disappears because a remote deletion won, subtract
//! that grade's change. Restoring the entire earlier deck row would erase
//! other cards studied since then. Keep this small record local so removal
//! does not need to decrypt a large packet on the collection thread.

use super::{review, rows::Change};
use anki_proto::decks::deck::Common;
use prost::Message;
use rusqlite::{params, Connection, Error::InvalidQuery, OptionalExtension, Result};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Serialize, Deserialize)]
pub(super) struct Contribution {
    pub log: Change,
    decks: Vec<DeckDelta>,
}

#[derive(Serialize, Deserialize)]
struct DeckDelta {
    id: i64,
    before: Vec<u8>,
    after: Vec<u8>,
}

fn counters(value: &Value) -> Result<Vec<u8>> {
    let common = review::decode(value).ok_or(InvalidQuery)?;
    Ok(Common {
        last_day_studied: common.last_day_studied,
        new_studied: common.new_studied,
        review_studied: common.review_studied,
        milliseconds_studied: common.milliseconds_studied,
        ..Default::default()
    }
    .encode_to_vec())
}

impl Contribution {
    // The caller verifies the single-review projection. Its inverse
    // (Undo) removes a row and has no additional grade to withdraw.
    pub fn from_projected(changes: &[Change]) -> Result<Option<Self>> {
        let Some(log) = changes
            .iter()
            .find(|c| c.table == "revlog" && c.before.is_null())
        else {
            return Ok(None);
        };
        let mut decks = vec![];
        for deck in changes.iter().filter(|c| c.table == "decks") {
            decks.push(DeckDelta {
                id: deck.key[0].as_i64().ok_or(InvalidQuery)?,
                before: counters(&deck.before[4])?,
                after: counters(&deck.after[4])?,
            });
        }
        Ok(Some(Self {
            log: log.clone(),
            decks,
        }))
    }

    // Read and update only the common column. Even fetching the full
    // deck row here would bring a large description back onto the owner.
    pub fn subtract(&self, db: &Connection, changed: &mut Vec<String>) -> Result<()> {
        let mut read = db.prepare_cached("SELECT common FROM decks WHERE id=?")?;
        let mut write = db.prepare_cached("UPDATE decks SET common=? WHERE id=?")?;
        let decode = |bytes: &[u8]| Common::decode(bytes).map_err(|_| InvalidQuery);
        for deck in &self.decks {
            let bytes: Option<Vec<u8>> = read.query_row([deck.id], |r| r.get(0)).optional()?;
            let Some(bytes) = bytes else { continue };
            let mut live = decode(&bytes)?;
            anki::decks::orbit::apply_daily_delta(
                &decode(&deck.after)?,
                &decode(&deck.before)?,
                &mut live,
            )
            .ok_or(InvalidQuery)?;
            let updated = live.encode_to_vec();
            if bytes != updated {
                write.execute(params![updated, deck.id])?;
                changed.push(format!("decks:[{}]", deck.id));
            }
        }
        Ok(())
    }
}
