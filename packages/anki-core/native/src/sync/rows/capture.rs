//! Remember which rows the native scheduler actually writes. The journal
//! reads the final rows at commit, so a row needs only one "before" image
//! even if Anki updates it five times during a single operation.
//!
//! A database repair can change a primary key in place. For example,
//! Anki may replace a timestamp that lies years in the future.
//!
//! ```text
//! SQL: UPDATE notes SET id=42 WHERE id=99
//!
//! key       before the statement       at commit       sent to peers
//! [99]      old note                   missing         delete
//! [42]      missing                    repaired note   insert
//! ```
//!
//! Looking up only 99 would tell every peer to delete the note. Both
//! lookups must happen BEFORE the update, including when a replacement
//! overwrites an existing destination. Changes to foreign keys such as
//! cards.nid are ordinary row updates in this same transaction.

use super::Table;
use crate::sync::settings;
use rusqlite::{Connection, Result};

impl Table {
    pub fn install(&self, db: &Connection) -> Result<()> {
        // Library items are derived from the allowed config dictionaries.
        if self.name == "library" {
            return Ok(());
        }
        let old = self.remember("old", "");
        let new = self.remember("new", "");
        // Short-circuit before any lookup on the usual path. A grade
        // changes many columns on a card but keeps the same identity.
        // Check each component of composite keys like (ntid, ord).
        let moved = self
            .columns
            .split(',')
            .take(self.keys)
            .map(|column| format!("old.{column} IS NOT new.{column}"))
            .collect::<Vec<_>>()
            .join(" OR ");
        let destination = self.remember("new", &format!("({moved}) AND "));
        let update = format!("{old}\n{destination}");
        for (event, body) in [("insert", &new), ("update", &update), ("delete", &old)] {
            // These triggers belong to the paired connection. Replay
            // disables them while publishing another device's writes.
            let name = self.name;
            db.execute_batch(&format!(
                "CREATE TEMP TRIGGER IF NOT EXISTS orbit_{name}_{event} BEFORE {event} ON main.{name}
                 WHEN (SELECT enabled FROM orbit_local)
                 BEGIN {body} END;"
            ))?;
        }
        Ok(())
    }

    fn remember(&self, alias: &str, condition: &str) -> String {
        let name = self.name;
        let key = self
            .columns
            .split(',')
            .take(self.keys)
            .map(|column| format!("{alias}.{column}"))
            .collect::<Vec<_>>()
            .join(",");
        // Apply the config allowlist to each key independently. Moving
        // between a private and a shared key must never expose the former.
        let filter = if name == "config" {
            settings::trigger_condition(alias)
        } else {
            String::new()
        };
        let before = self.projection();
        let where_key = self.predicate(alias);
        format!(
            "INSERT INTO orbit_touched(kind,k,prior)
             SELECT '{name}',json_array({key}),(SELECT {before} FROM {name} WHERE {where_key})
             WHERE {condition}NOT EXISTS (SELECT 1 FROM orbit_touched WHERE kind='{name}' AND k=json_array({key})){filter};"
        )
    }
}
