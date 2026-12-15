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
        let db = Connection::open(private.join("state.sqlite"))?;
        db.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF;
        CREATE TABLE IF NOT EXISTS scans(singleton INTEGER PRIMARY KEY,stamp TEXT,checked INTEGER);
        CREATE TABLE IF NOT EXISTS stream(singleton INTEGER PRIMARY KEY CHECK(singleton=1), identity TEXT, cursor INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS files(name TEXT PRIMARY KEY, local TEXT NOT NULL, stamp TEXT, confirmed TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS initial(name TEXT PRIMARY KEY,hash TEXT NOT NULL,size INTEGER NOT NULL,
            chunks TEXT NOT NULL,next TEXT UNIQUE NOT NULL,position INTEGER NOT NULL DEFAULT 0,
            offset INTEGER NOT NULL DEFAULT 0,failures INTEGER NOT NULL DEFAULT 0);
        CREATE INDEX IF NOT EXISTS initial_order ON initial(failures);
        CREATE TABLE IF NOT EXISTS staged(id TEXT PRIMARY KEY) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS outbox(seq INTEGER PRIMARY KEY,id TEXT UNIQUE,body TEXT,name TEXT);
        CREATE INDEX IF NOT EXISTS pending_by_file ON outbox(name);
        CREATE TABLE IF NOT EXISTS received(id TEXT PRIMARY KEY,cursor INTEGER UNIQUE);
        CREATE TABLE IF NOT EXISTS partial(transfer TEXT PRIMARY KEY, name TEXT,base TEXT,hash TEXT,size INTEGER,offset INTEGER);
        CREATE TABLE IF NOT EXISTS partial_seek(transfer TEXT, offset INTEGER, cursor INTEGER UNIQUE, digest BLOB NOT NULL, PRIMARY KEY(transfer,offset));
        CREATE TABLE IF NOT EXISTS repair_scan(singleton INTEGER PRIMARY KEY CHECK(singleton=1), cursor INTEGER NOT NULL, digest BLOB NOT NULL);
        CREATE TABLE IF NOT EXISTS install(name TEXT PRIMARY KEY,hash TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS preview_receipt(singleton INTEGER PRIMARY KEY CHECK(singleton=1), cursor INTEGER NOT NULL, digest TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS previews(name TEXT PRIMARY KEY, through INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS conflicts(cursor INTEGER PRIMARY KEY,name TEXT,previous TEXT,incoming TEXT);")?;
        let identity = crypto::digest(secret.as_bytes());
        let tx = db.unchecked_transaction()?;
        if tx.execute("INSERT OR IGNORE INTO stream VALUES(1,?1,0)", [&identity])? == 1 {
            super::seed::initialize(&tx, &private)?;
        }
        if tx.query_row("SELECT identity FROM stream", [], |r| r.get::<_, String>(0))? != identity {
            return Err("Media belongs to a different collection.".into());
        }
        crate::queue_time::Queue::Media.install(&tx)?;
        Media.install(&tx)?;
        tx.commit()?;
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
        let remaining = count("SELECT count(*) FROM initial")?;
        if remaining > 0 {
            state["seedRemaining"] = remaining.into()
        }
        Ok(state)
    }
}
