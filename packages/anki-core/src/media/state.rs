//! A filename can have three different states. The last confirmed version
//! is what ordered replay says should be there. The last local version is
//! what Orbit remembers seeing on disk. The actual file can change outside
//! Orbit between scans. Keep those observations separate.
//!
//! ```text
//! confirmed differs from local -> an install may be needed
//! disk differs from local      -> first preserve the user's change
//! ```
//!
//! The database and partial downloads live outside the rendered media
//! folder. A scan must never treat its own temporary files as new content.

use super::{
    crypto::{self, Packet},
    directory, Result,
};
use crate::checkpoint::Stream::Media;
use ring::aead;
use rusqlite::Connection;
use serde_json::{json, Value};
use std::path::PathBuf;

pub struct Store {
    pub db: Connection,
    pub media: PathBuf,
    pub private: PathBuf,
    pub key: aead::LessSafeKey,
}

impl Store {
    pub fn open(media: PathBuf, secret: &str) -> Result<Self> {
        let key = crypto::media_key(secret)?;
        if !media.symlink_metadata()?.is_dir() {
            return Err("Missing media folder.".into());
        }
        let private = media
            .parent()
            .ok_or("Missing media parent.")?
            .join("orbit-media");
        directory(&private)?;
        let db = super::journal::open(&private, secret)?;
        Ok(Self {
            db,
            media,
            private,
            key,
        })
    }

    pub fn cursor(&self) -> Result<i64> {
        Ok(self
            .db
            .query_row("SELECT cursor FROM stream", [], |r| r.get(0))?)
    }

    pub fn has_pending(&self, name: &str) -> Result<bool> {
        Ok(self.db.query_row(
            "SELECT EXISTS(SELECT 1 FROM outbox WHERE name=?1)",
            [name],
            |r| r.get(0),
        )?)
    }

    pub fn pending(&self, priority: Option<&str>) -> Result<Value> {
        // Reorder independent files only. Within a file every chunk and
        // replacement must retain its original sequence across retries.
        let mut stmt = self.db.prepare(if priority.is_some() {
            "SELECT id,body FROM outbox WHERE name=?1 ORDER BY seq LIMIT 64"
        } else {
            "SELECT id,body FROM outbox ORDER BY seq LIMIT 64"
        })?;
        let mut rows = if let Some(name) = priority {
            stmt.query([name])?
        } else {
            stmt.query([])?
        };
        let mut packets = vec![];
        let mut size = 0;
        while let Some(row) = rows.next()? {
            let body: String = row.get(1)?;
            if size + body.len() > 256 * 1024 && !packets.is_empty() {
                break;
            }
            size += body.len();
            packets.push(Packet {
                id: row.get(0)?,
                body,
            });
        }
        let (cursor, checkpoint) = Media.current(&self.db)?;
        let mut page = json!({"cursor":cursor,"checkpoint":checkpoint,"packets":packets});
        super::preview::attach_receipt(self, &mut page)?;
        Ok(page)
    }

    pub fn status(&self) -> Result<Value> {
        let count = |sql| self.db.query_row(sql, [], |r| r.get::<_, i64>(0));
        let mut state = json!({"cursor":self.cursor()?,
            "pending":count("SELECT count(*) FROM outbox")?,
            "conflicts":count("SELECT count(*) FROM conflicts")?,
            "receiving":count("SELECT count(*) FROM partial")?});
        let remaining =
            count("SELECT (SELECT count(*) FROM initial) + (SELECT count(*) FROM archived_seed)")?;
        if remaining > 0 {
            state["seedRemaining"] = remaining.into()
        }
        Ok(state)
    }
}
