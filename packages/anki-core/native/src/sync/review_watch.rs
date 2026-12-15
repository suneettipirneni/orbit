//! A review turn lasts from showing the question until the student grades
//! it. The card can keep the same ID even when a remote edit changes the
//! answer, template or scheduling preset. Capture the relationships once
//! when the question is shown, before another device can replace them.
//!
//!     card -> note -> note type -> fields and templates
//!       |
//!       +-> home deck -> scheduling preset
//!
//! Both hosts keep the watch with the local turn. It never travels to the
//! relay. IDs are decimal strings so JavaScript cannot round a SQLite ID.
//! This is separate from ReviewScope, which protects the scheduler queue.
//! Rebuilding that queue need not interrupt an unrelated revealed answer.

use super::versions::presets;
use rusqlite::{Connection, Error::InvalidQuery, Result};
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Watch {
    card_id: String,
    note_id: String,
    type_id: String,
    deck_id: String,
    preset_id: String,
}

fn preset(kind: &[u8]) -> Result<String> {
    Ok(presets::from_kind(kind)?.unwrap_or(1).to_string())
}

impl Watch {
    pub(super) fn capture(db: &Connection, card: &str) -> Result<Self> {
        // A filtered deck temporarily borrows a card. The original deck
        // still supplies its preset, so use odid until the card returns.
        let id = card.parse::<i64>().map_err(|_| InvalidQuery)?;
        db.prepare_cached(
            "SELECT c.nid, n.mid, d.id, d.kind FROM cards c
             JOIN notes n ON n.id=c.nid
             JOIN decks d ON d.id=coalesce(nullif(c.odid,0),c.did)
             WHERE c.id=?",
        )?
        .query_row([id], |row| {
            Ok(Self {
                card_id: id.to_string(),
                note_id: row.get::<_, i64>(0)?.to_string(),
                type_id: row.get::<_, i64>(1)?.to_string(),
                deck_id: row.get::<_, i64>(2)?.to_string(),
                preset_id: preset(row.get_ref(3)?.as_blob().map_err(|_| InvalidQuery)?)?,
            })
        })
    }

    pub(super) fn affected(&self, db: &Connection, keys: &[String]) -> Result<bool> {
        // The local journal collapses large imports to "collection" and
        // redacts config names. Replay can supply individual config keys.
        let direct = [
            format!("cards:[{}]", self.card_id),
            format!("notes:[{}]", self.note_id),
            format!("notetypes:[{}]", self.type_id),
            format!("deck_config:[{}]", self.preset_id),
        ];
        let fields = format!("fields:[{},", self.type_id);
        let templates = format!("templates:[{},", self.type_id);
        if keys.iter().any(|key| {
            matches!(key.as_str(), "collection" | "config")
                || key.starts_with("config:")
                || direct.contains(key)
                || key.starts_with(&fields)
                || key.starts_with(&templates)
        }) {
            return Ok(true);
        }

        // Deck renames and daily counts are harmless. Read the assignment
        // only if this deck changed. Missing or unreadable decks fail the
        // check, so the host discards the stale turn before another tap.
        if !keys.contains(&format!("decks:[{}]", self.deck_id)) {
            return Ok(false);
        }
        let current = db
            .prepare_cached("SELECT kind FROM decks WHERE id=?")?
            .query_row([&self.deck_id], |row| {
                preset(row.get_ref(0)?.as_blob().map_err(|_| InvalidQuery)?)
            })?;
        Ok(current != self.preset_id)
    }
}
