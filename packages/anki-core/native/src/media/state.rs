use super::{
    crypto::{self, Packet},
    directory, Result,
};
use ring::aead;
use rusqlite::{params, Connection};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{fs, path::PathBuf};

pub struct Store {
    pub db: Connection,
    pub media: PathBuf,
    pub private: PathBuf,
    pub key: aead::LessSafeKey,
}

#[derive(Deserialize)]
struct Seed {
    name: String,
    sha256: String,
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
        CREATE TABLE IF NOT EXISTS outbox(seq INTEGER PRIMARY KEY,id TEXT UNIQUE,body TEXT,name TEXT);
        CREATE INDEX IF NOT EXISTS pending_by_file ON outbox(name);
        CREATE TABLE IF NOT EXISTS received(id TEXT PRIMARY KEY,cursor INTEGER UNIQUE);
        CREATE TABLE IF NOT EXISTS partial(transfer TEXT PRIMARY KEY, name TEXT,base TEXT,hash TEXT,size INTEGER,offset INTEGER);
        CREATE TABLE IF NOT EXISTS install(name TEXT PRIMARY KEY,hash TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS previews(name TEXT PRIMARY KEY, through INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS conflicts(cursor INTEGER PRIMARY KEY,name TEXT,previous TEXT,incoming TEXT);")?;
        let identity = crypto::digest(secret.as_bytes());
        let tx = db.unchecked_transaction()?;
        if tx.execute("INSERT OR IGNORE INTO stream VALUES(1,?1,0)", [&identity])? == 1 {
            // Seed hashes avoid retransmitting every attachment after joining.
            // The first scan still checks actual bytes for offline edits.
            let seed = private.join("seed.json");
            if seed.try_exists()? {
                let files: Vec<Seed> = serde_json::from_slice(&fs::read(seed)?)?;
                for f in files {
                    if !crypto::valid_digest(&f.sha256) {
                        return Err("Invalid seed digest.".into());
                    }
                    if super::valid_name(&f.name) {
                        tx.execute(
                            "INSERT INTO files VALUES(?1,?2,NULL,?2)",
                            params![f.name, f.sha256],
                        )?;
                    }
                }
            }
        }
        if tx.query_row("SELECT identity FROM stream", [], |r| r.get::<_, String>(0))? != identity {
            return Err("Media belongs to a different collection.".into());
        }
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
        Ok(json!({"cursor":self.cursor()?,"packets":packets}))
    }

    pub fn status(&self) -> Result<Value> {
        let count = |sql| self.db.query_row(sql, [], |r| r.get::<_, i64>(0));
        Ok(json!({"cursor":self.cursor()?,
            "pending":count("SELECT count(*) FROM outbox")?,
            "conflicts":count("SELECT count(*) FROM conflicts")?,
            "receiving":count("SELECT count(*) FROM partial")?}))
    }
}
