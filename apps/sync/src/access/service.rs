//! A pause controls admission, without modifying any device's permission.
//! The existing access lock gives the owner a precise stopping point.
//!
//!    device A   [read lock: append + commit] --> reply may still travel
//!    operator                            [write: persist pause] --> OK
//!    device B   ...waiting on a body or long poll... [read] --> HTTP 503
//!
//! A slow network connection never holds a lock. A slow transaction can
//! delay the pause response, but once it succeeds no later transaction can
//! pass the gate until an owner resumes. A restart reads the same decision.
//! Device revocation remains available during maintenance.

use super::{Credential, Role};
use crate::log::{storage_error, Log, Usage};
use axum::{extract::State, http::StatusCode, Extension, Json};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Default, Serialize)]
pub(super) struct Policy {
    paused: bool,
    revision: i64,
}

impl Policy {
    pub(super) fn load(db: &Connection) -> rusqlite::Result<Self> {
        // Older registries have no policy. Initialize once. A missing row
        // after installation is damage, not permission to reopen transfers.
        if !db.table_exists(None, "service")? {
            db.execute_batch(
                "BEGIN IMMEDIATE;
                 CREATE TABLE service(
                    id INTEGER PRIMARY KEY CHECK(id=1),
                    paused INTEGER NOT NULL CHECK(paused IN (0,1)),
                    revision INTEGER NOT NULL CHECK(revision>=0)
                 ) STRICT;
                 INSERT INTO service VALUES(1,0,0);
                 COMMIT;",
            )?;
        }
        db.query_row(
            "SELECT paused, revision FROM service WHERE id=1",
            [],
            |row| {
                Ok(Self {
                    paused: row.get(0)?,
                    revision: row.get(1)?,
                })
            },
        )
    }

    pub(super) fn admit(&self) -> Result<(), StatusCode> {
        if self.paused {
            // A normal transient failure preserves the outbox and retries
            // automatically. A 401 would instead ask people to reauthorize.
            return Err(StatusCode::SERVICE_UNAVAILABLE);
        }
        Ok(())
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Change {
    paused: bool,
    revision: i64,
}

#[derive(Serialize)]
pub struct Report {
    #[serde(flatten)]
    policy: Policy,
    collection: Usage,
    media: Usage,
}

// Only aggregate log measurements leave this endpoint. No grant IDs,
// packet bodies, filenames, keys or caller-provided strings are included.
pub async fn inspect(
    uri: axum::http::Uri,
    State((collection, media)): State<(Log, Log)>,
    Extension(owner): Extension<Credential>,
) -> Result<Json<Report>, StatusCode> {
    tokio::task::spawn_blocking(move || {
        let policy = owner
            .access
            .gate
            .read()
            .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?;
        owner.check(Role::Owner)?;
        // The default response is suitable for diagnostics. Return
        // receipts only to an owner explicitly checking a paused relay.
        // Holding the admission gate pins both streams until we finish.
        let usage = if policy.paused && uri.query() == Some("history=1") {
            Log::usage_with_checkpoint
        } else {
            Log::usage
        };
        Ok(Json(Report {
            policy: *policy,
            collection: usage(&collection)?,
            media: usage(&media)?,
        }))
    })
    .await
    .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?
}

// Compare the revision the operator actually inspected. In particular,
// retrying a lost resume response must never undo a newer pause. Keep the
// write independent of the log measurements so a damaged log cannot block
// an emergency pause.
pub async fn change(
    Extension(owner): Extension<Credential>,
    Json(input): Json<Change>,
) -> Result<StatusCode, StatusCode> {
    tokio::task::spawn_blocking(move || {
        let mut policy = owner
            .access
            .gate
            .write()
            .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?;
        owner.check(Role::Owner)?;
        if input.revision != policy.revision {
            return Err(StatusCode::CONFLICT);
        }
        if input.paused == policy.paused {
            return Ok(StatusCode::NO_CONTENT);
        }
        let rows = owner
            .db()?
            .execute(
                "UPDATE service SET paused=?1, revision=revision+1 WHERE id=1 AND revision=?2",
                (input.paused, input.revision),
            )
            .map_err(storage_error)?;
        if rows != 1 {
            return Err(StatusCode::CONFLICT);
        }
        policy.revision += 1;
        policy.paused = input.paused;
        owner.access.revision.send_replace(());
        Ok(StatusCode::NO_CONTENT)
    })
    .await
    .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?
}
