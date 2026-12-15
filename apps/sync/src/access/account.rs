//! Account approval is an additional gate on existing grants. A signed-in
//! browser can pause a grant, but cannot manufacture a device credential.
//! Read the current session on the blocking worker, including after a poll.
//! No HTTP call to the account service sits on the sync path.

use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use std::{env, sync::Mutex};

pub(super) struct Account {
    db: Mutex<Connection>,
    collection: String,
    user: String,
}

impl Account {
    pub(super) fn open(
        registry: Option<&Connection>,
    ) -> Result<Option<Self>, Box<dyn std::error::Error>> {
        let path = env::var_os("ORBIT_ACCOUNTS_DB");
        let Some(registry) = registry else {
            return if path.is_some() {
                Err("Accounts require a per-device registry.".into())
            } else {
                Ok(None)
            };
        };
        if !registry.table_exists(None, "orbit_binding")? {
            return if path.is_some() {
                Err("Bind this relay to an Orbit account before starting it.".into())
            } else {
                Ok(None)
            };
        }
        let (collection, user): (String, String) = registry.query_row(
            "SELECT id,userId FROM orbit_binding WHERE singleton=1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?;
        let db = Connection::open_with_flags(
            path.ok_or("This relay requires ORBIT_ACCOUNTS_DB.")?,
            OpenFlags::SQLITE_OPEN_READ_ONLY,
        )?;
        db.execute_batch("PRAGMA trusted_schema=OFF")?;
        db.query_row(
            "SELECT 1 FROM orbit_collection WHERE id=? AND userId=?",
            params![collection, user],
            |_| Ok(()),
        )?;
        Ok(Some(Self {
            db: Mutex::new(db),
            collection,
            user,
        }))
    }

    pub(super) fn approved(&self, registry: &Connection, hash: &str) -> rusqlite::Result<bool> {
        // A claimed invitation is permanently bound to one device. Checking
        // its original verifier keeps approval stable across claim retries.
        let invite: Option<String> = registry
            .prepare_cached("SELECT verifier FROM grants WHERE role='invite' AND claimed=?")?
            .query_row([hash], |row| row.get(0))
            .optional()?;
        let db = self.db.lock().map_err(|_| rusqlite::Error::InvalidQuery)?;
        let mut stmt = db.prepare_cached(
            "SELECT EXISTS(SELECT 1 FROM orbit_active WHERE id=? AND userId=? AND grantHash=?)",
        )?;
        stmt.query_row(
            params![
                self.collection,
                self.user,
                invite.as_deref().unwrap_or(hash)
            ],
            |row| row.get(0),
        )
    }
}
