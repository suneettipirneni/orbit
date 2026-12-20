//! A queue timestamp answers one operational question. How long has the
//! device been holding work for the relay? Store the device's wall clock
//! in seconds alongside each row. Never put it inside a packet or use it
//! to choose a winning grade. Only server order decides that.
//!
//!    save at 10:00 -> restart at 11:00 -> retry at 12:00
//!         |                                     |
//!         +--- queued_at stays 10:00 -----------+
//!
//! A nullable column lets older writers continue inserting rows, and
//! existing pending edits can be upgraded without being rewritten. An
//! unknown start time must stay unknown. Using the upgrade time would
//! make a month of unreplicated work appear to be a fresh save.

use rusqlite::{Connection, Result};

pub enum Queue {
    Collection,
    SavedFiles,
    Media,
}

impl Queue {
    // Called in the same opening transaction as the stream identity
    // check. All SQL identifiers come from this fixed list.
    pub fn install(self, db: &Connection) -> Result<()> {
        let table = match self {
            Self::Collection => "orbit_outbox",
            Self::SavedFiles => "orbit_media_jobs",
            Self::Media => "outbox",
        };
        let present: bool = db.query_row(
            "SELECT EXISTS(SELECT 1 FROM pragma_table_info(?1) WHERE name='queued_at')",
            [table],
            |row| row.get(0),
        )?;
        if !present {
            db.execute_batch(&format!("ALTER TABLE {table} ADD COLUMN queued_at INTEGER"))?;
        }
        Ok(())
    }
}
