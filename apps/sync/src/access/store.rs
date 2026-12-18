//! Grants are independent of collection encryption. The relay persists
//! verifiers of random credentials, never raw device or invitation secrets.
//!
//! Bind the invite and insert the device in one transaction. On retry
//! compare against that original binding to survive a lost acknowledgement.
//!
//! ```text
//! unclaimed + D -> bind D
//! claimed D + D -> success only while D is still authorized
//! claimed D + E -> conflict
//! ```
//!
//! The retry never issues a second secret. The device generated and kept
//! the one whose verifier it sent before making the first request.

use super::{valid, Authority, Role};
use crate::log::storage_error;
use axum::http::StatusCode;
use ring::signature::Ed25519KeyPair;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

const IDLE: i64 = 30 * 86400;
const INVITE: i64 = 86400;

pub fn initialize(db: &mut Connection) -> rusqlite::Result<()> {
    db.execute_batch(
        "PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF;",
    )?;
    let tx = db.transaction()?;
    // Enrollment creates only the bootstrap table. Consume it exactly once
    // in the same transaction as creation of the permanent access registry.
    if tx.table_exists(None, "bootstrap")? {
        tx.execute_batch(
            "CREATE TABLE grants(
            verifier TEXT PRIMARY KEY CHECK(length(verifier)=64),
            role TEXT NOT NULL CHECK(role IN ('owner','device','invite')),
            client TEXT NOT NULL, created INTEGER NOT NULL DEFAULT(unixepoch()),
            seen INTEGER NOT NULL DEFAULT(unixepoch()),
            claimed TEXT REFERENCES grants(verifier), revoked INTEGER
        ) STRICT;
        CREATE UNIQUE INDEX grant_id ON grants(substr(verifier,1,16));
        INSERT INTO grants(verifier,role,client) SELECT verifier,role,client FROM bootstrap;
        DROP TABLE bootstrap;",
        )?;
    }
    if tx.query_row("SELECT count(*) FROM grants WHERE role='owner'", [], |r| {
        r.get::<_, i64>(0)
    })? != 1
    {
        return Err(rusqlite::Error::InvalidQuery);
    }
    tx.execute_batch(
        "CREATE INDEX IF NOT EXISTS grant_claim ON grants(claimed) WHERE role='invite'",
    )?;
    tx.commit()
}

pub fn allowed(db: &Connection, hash: &str, role: Role) -> rusqlite::Result<bool> {
    let (kind, age) = match role {
        Role::Device => ("device", IDLE),
        Role::Invite => ("invite", INVITE),
        Role::Owner => ("owner", 0),
    };
    let age_since_seen = db
        .query_row(
            "SELECT unixepoch()-seen FROM grants WHERE verifier=?1 AND role=?2 AND revoked IS NULL
         AND (?3=0 OR seen>unixepoch()-?3)",
            params![hash, kind, age],
            |row| row.get::<_, i64>(0),
        )
        .optional()?;
    // Throttle disk writes while both idle polls are running. An invitation
    // has an absolute expiry and retries must never extend its lifetime.
    if age_since_seen.is_some_and(|seconds| seconds >= 60) && matches!(role, Role::Device) {
        db.execute(
            "UPDATE grants SET seen=unixepoch() WHERE verifier=?1 AND seen<=unixepoch()-60",
            [hash],
        )?;
    }
    Ok(age_since_seen.is_some())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Claim {
    verifier: String,
    client: String,
}

pub fn claim(
    db: &mut Connection,
    hash: &str,
    claim: Claim,
    delegation: Option<(&Authority, &Ed25519KeyPair)>,
) -> Result<(), StatusCode> {
    if !valid(&claim.verifier) || !matches!(claim.client.as_str(), "ios" | "desktop") {
        return Err(StatusCode::BAD_REQUEST);
    }
    let tx = db.transaction().map_err(storage_error)?;
    if !allowed(&tx, hash, Role::Invite).map_err(storage_error)? {
        return Err(StatusCode::UNAUTHORIZED);
    }
    let bound: Option<String> = tx
        .query_row(
            "SELECT claimed FROM grants WHERE verifier=?1",
            [hash],
            |r| r.get(0),
        )
        .map_err(storage_error)?;
    if let Some(existing) = bound {
        if let Some((authority, _)) = delegation {
            if !authority
                .allows(&tx, &existing, Role::Device)
                .map_err(storage_error)?
            {
                return Err(StatusCode::UNAUTHORIZED);
            }
        }
        // A lost HTTP response can be retried by the same installation.
        // No credentials are returned by this endpoint, even on a retry.
        if existing != claim.verifier
            || !allowed(&tx, &existing, Role::Device).map_err(storage_error)?
        {
            return Err(StatusCode::CONFLICT);
        }
    } else {
        if tx
            .execute(
                "INSERT OR IGNORE INTO grants(verifier,role,client) VALUES(?1,'device',?2)",
                params![claim.verifier, claim.client],
            )
            .map_err(storage_error)?
            != 1
        {
            return Err(StatusCode::CONFLICT);
        }
        if let Some((authority, key)) = delegation {
            authority.bind(&tx, hash, &claim.verifier, key)?;
        }
        tx.execute(
            "UPDATE grants SET claimed=?1 WHERE verifier=?2",
            params![claim.verifier, hash],
        )
        .map_err(storage_error)?;
    }
    tx.commit().map_err(storage_error)
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase", deny_unknown_fields)]
pub enum Command {
    List,
    Invite {
        verifier: String,
        delegate: Option<String>,
        signature: Option<String>,
    },
    Revoke {
        id: String,
    },
    RevokeOthers {
        id: String,
    },
    Resume {
        id: String,
    },
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    id: String,
    client: String,
    created: i64,
    last_seen: i64,
    status: String,
    invitation: Option<String>,
}

pub fn manage(
    db: &mut Connection,
    action: Command,
    authority: Option<&Authority>,
) -> Result<Vec<Session>, StatusCode> {
    let tx = db.transaction().map_err(storage_error)?;
    let changed = match action {
        Command::List => None,
        Command::Invite {
            verifier,
            delegate,
            signature,
        } if valid(&verifier) => {
            let inserted = tx
                .execute(
                    "INSERT OR IGNORE INTO grants(verifier,role,client)
                     VALUES(?1,'invite','invitation')",
                    [&verifier],
                )
                .map_err(storage_error)?;
            if inserted == 0 {
                return Err(StatusCode::CONFLICT);
            }
            match (authority, delegate, signature) {
                (Some(root), Some(key), Some(proof)) => root.invite(&tx, &verifier, key, proof)?,
                (None, None, None) => {}
                _ => return Err(StatusCode::UNAUTHORIZED),
            }
            None
        }
        Command::Invite { .. } => return Err(StatusCode::BAD_REQUEST),
        Command::Revoke { id } => Some(tx.execute(
            "UPDATE grants SET revoked=unixepoch() WHERE role!='owner' AND revoked IS NULL
             AND (substr(verifier,1,16)=?1 OR verifier IN
             (SELECT claimed FROM grants WHERE role='invite' AND substr(verifier,1,16)=?1))",
            [id],
        )),
        Command::RevokeOthers { id } => {
            // A typo must never revoke every authorized device.
            let keep: String = tx
                .query_row(
                    "SELECT verifier FROM grants WHERE substr(verifier,1,16)=?1 AND role='device'
                 AND revoked IS NULL AND seen>unixepoch()-?2",
                    params![id, IDLE],
                    |r| r.get(0),
                )
                .optional()
                .map_err(storage_error)?
                .ok_or(StatusCode::CONFLICT)?;
            tx.execute(
                "UPDATE grants SET revoked=unixepoch() WHERE role!='owner'
                AND verifier!=?1 AND (claimed IS NULL OR claimed!=?1) AND revoked IS NULL",
                [keep],
            )
            .map_err(storage_error)?;
            None
        }
        // An owner can confirm a device returning after prolonged offline
        // study. This path can never reauthorize a deliberately revoked key.
        Command::Resume { id } => Some(tx.execute(
            "UPDATE grants SET seen=unixepoch() WHERE role='device' AND substr(verifier,1,16)=?1
             AND revoked IS NULL AND seen<=unixepoch()-?2",
            params![id, IDLE],
        )),
    };
    if let Some(result) = changed {
        if result.map_err(storage_error)? == 0 {
            return Err(StatusCode::CONFLICT);
        }
    }
    tx.commit().map_err(storage_error)?;
    sessions(db).map_err(storage_error)
}

fn sessions(db: &Connection) -> rusqlite::Result<Vec<Session>> {
    let mut stmt = db.prepare(
        "SELECT substr(g.verifier,1,16),g.client,g.created,g.seen,
         CASE WHEN g.revoked IS NOT NULL THEN 'revoked'
              WHEN g.role='invite' AND g.seen<=unixepoch()-?1 THEN 'expired'
              WHEN g.role='invite' THEN 'waiting'
              WHEN g.seen=0 THEN 'paused'
              WHEN g.seen<=unixepoch()-?2 THEN 'expired' ELSE 'active' END,
         substr(i.verifier,1,16)
         FROM grants g LEFT JOIN grants i ON i.claimed=g.verifier
         WHERE g.role!='owner' AND g.claimed IS NULL ORDER BY g.created,g.rowid",
    )?;
    let rows = stmt.query_map(params![INVITE, IDLE], |r| {
        Ok(Session {
            id: r.get(0)?,
            client: r.get(1)?,
            created: r.get(2)?,
            last_seen: r.get(3)?,
            status: r.get(4)?,
            invitation: r.get(5)?,
        })
    })?;
    rows.collect()
}
