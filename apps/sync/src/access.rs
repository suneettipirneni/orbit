//! Data requests, one-use invitations and operator commands have disjoint
//! credentials. Access checks never need the collection encryption key.
//!
//! An invitation grants permission to register one device. The device
//! then authenticates with its own secret. Revoking that grant blocks
//! future access through this service. It cannot erase a replica or
//! rotate the key already held by a paired device.
//!
//! ```text
//! owner -> manage grants    invite -> claim    device -> data routes
//! ```
//!
//! Check grants again at the point of use. A long poll may have started
//! while the device was still authorized.

mod account;
mod membership;
use membership::Authority;
use ring::signature::Ed25519KeyPair;
pub(crate) mod recovery;
pub mod service;
mod store;
use crate::{log::storage_error, protocol::valid_hex};
use axum::{
    http::{header, HeaderMap, StatusCode},
    Extension, Json,
};
use rusqlite::Connection;
use sha2::{Digest, Sha256};
use std::{
    path::Path,
    sync::{Arc, Mutex, RwLock},
};
use subtle::ConstantTimeEq;
use tokio::sync::watch;

#[derive(Clone, Copy)]
pub enum Role {
    Device,
    Invite,
    Owner,
}

fn valid(s: &str) -> bool {
    s.len() == 64 && valid_hex(s)
}

// Only the owner of this enrollment may authorize a retention floor.
// Reuse startup pin checks before trusting even a correctly signed backup.
pub(crate) fn verify_retention(
    db: &Connection,
    message: &[u8],
    signature: &[u8],
) -> Result<(), Box<dyn std::error::Error>> {
    if !Authority::load(Some(db))?.is_some_and(|root| root.verifies_statement(message, signature)) {
        return Err("Invalid owner signature for retention.".into());
    }
    Ok(())
}

pub struct Access {
    authority: Option<Authority>,
    account: Option<account::Account>,
    db: Option<Mutex<Connection>>,
    legacy: Option<String>,
    // Readers hold this lock only during a storage operation. Slow bodies
    // and long polls must never keep an owner from revoking a session.
    gate: RwLock<service::Policy>,
    revision: watch::Sender<()>,
}

#[derive(Clone)]
pub struct Credential {
    access: Arc<Access>,
    hash: String,
    claim_key: Option<Arc<Ed25519KeyPair>>,
    revision: watch::Receiver<()>,
}

impl Access {
    pub fn open(root: &Path) -> Result<Arc<Self>, Box<dyn std::error::Error>> {
        let path = root.join("access.sqlite");
        let (db, legacy, policy, authority) = if path.try_exists()? {
            let mut db = Connection::open(path)?;
            db.execute_batch("PRAGMA trusted_schema=OFF")?;
            let authority = Authority::load(Some(&db))?;
            store::initialize(&mut db)?;
            let policy = service::Policy::load(&db)?;
            (Some(db), None, policy, authority)
        } else {
            let raw = std::fs::read_to_string(root.join("token"))?;
            if !valid(raw.trim()) {
                return Err("Invalid legacy token file.".into());
            }
            (
                None,
                Some(verifier(raw.trim())),
                service::Policy::default(),
                Authority::load(None)?,
            )
        };
        Ok(Arc::new(Self {
            authority,
            account: account::Account::open(db.as_ref())?,
            db: db.map(Mutex::new),
            legacy,
            gate: RwLock::new(policy),
            revision: watch::channel(()).0,
        }))
    }

    pub async fn authenticate(
        self: &Arc<Self>,
        headers: &HeaderMap,
        role: Role,
    ) -> Result<Credential, StatusCode> {
        let token = headers
            .get(header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.strip_prefix("Bearer "))
            .filter(|t| valid(t))
            .ok_or(StatusCode::UNAUTHORIZED)?;
        let credential = Credential {
            access: self.clone(),
            hash: verifier(token),
            claim_key: if matches!(role, Role::Invite) && self.authority.is_some() {
                let bytes = hex::decode(token).map_err(|_| StatusCode::UNAUTHORIZED)?;
                Some(Arc::new(
                    Ed25519KeyPair::from_seed_unchecked(&bytes)
                        .map_err(|_| StatusCode::UNAUTHORIZED)?,
                ))
            } else {
                None
            },
            // Subscribe before the first check so revocation during body parsing
            // cannot leave a denied reader asleep until the idle timeout.
            revision: self.revision.subscribe(),
        };
        tokio::task::spawn_blocking(move || {
            credential.check(role)?;
            if !matches!(role, Role::Owner) {
                let _gate = credential.admit()?;
            }
            Ok(credential)
        })
        .await
        .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?
    }
}

fn verifier(token: &str) -> String {
    hex::encode(Sha256::digest(token.as_bytes()))
}

impl Credential {
    fn db(&self) -> Result<std::sync::MutexGuard<'_, Connection>, StatusCode> {
        self.access
            .db
            .as_ref()
            .ok_or(StatusCode::UNAUTHORIZED)?
            .lock()
            .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)
    }
    fn check(&self, role: Role) -> Result<(), StatusCode> {
        let allowed = if let Some(token) = &self.access.legacy {
            matches!(role, Role::Device) && bool::from(token.as_bytes().ct_eq(self.hash.as_bytes()))
        } else {
            let db = self.db()?;
            let approved = match &self.access.account {
                Some(account) => account.approved(&db, &self.hash).map_err(storage_error)?,
                // A new binding must lock even a relay left running during setup.
                None => !db
                    .table_exists(None, "orbit_binding")
                    .map_err(storage_error)?,
            };
            let member = match &self.access.authority {
                Some(root) => root.allows(&db, &self.hash, role).map_err(storage_error)?,
                None => true,
            };
            member && approved && store::allowed(&db, &self.hash, role).map_err(storage_error)?
        };
        if allowed {
            Ok(())
        } else {
            Err(StatusCode::UNAUTHORIZED)
        }
    }
    // Keep this guard alive until the final read or write has finished.
    fn admit(&self) -> Result<std::sync::RwLockReadGuard<'_, service::Policy>, StatusCode> {
        let guard = self
            .access
            .gate
            .read()
            .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?;
        guard.admit()?;
        Ok(guard)
    }

    pub fn subscribe(&self) -> watch::Receiver<()> {
        self.revision.clone()
    }

    // Recheck after the HTTP body or a long poll. A completed revocation
    // fences both logs and seed reads, including requests already in flight.
    pub fn authorized<T>(
        &self,
        operation: impl FnOnce() -> Result<T, StatusCode>,
    ) -> Result<T, StatusCode> {
        let _gate = self.admit()?;
        self.check(Role::Device)?;
        operation()
    }
}

pub async fn claim(
    Extension(user): Extension<Credential>,
    Json(input): Json<store::Claim>,
) -> Result<StatusCode, StatusCode> {
    tokio::task::spawn_blocking(move || {
        let _gate = user.admit()?;
        user.check(Role::Invite)?;
        let delegation = match &user.access.authority {
            Some(root) => Some((
                root,
                user.claim_key.as_deref().ok_or(StatusCode::UNAUTHORIZED)?,
            )),
            None => None,
        };
        store::claim(&mut *user.db()?, &user.hash, input, delegation)?;
        Ok(StatusCode::NO_CONTENT)
    })
    .await
    .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?
}

pub async fn manage(
    Extension(user): Extension<Credential>,
    Json(input): Json<store::Command>,
) -> Result<Json<Vec<store::Session>>, StatusCode> {
    tokio::task::spawn_blocking(move || {
        let revoke = matches!(
            input,
            store::Command::Revoke { .. } | store::Command::RevokeOthers { .. }
        );
        let _gate = user
            .access
            .gate
            .write()
            .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?;
        user.check(Role::Owner)?;
        let sessions = store::manage(&mut *user.db()?, input, user.access.authority.as_ref())?;
        if revoke {
            user.access.revision.send_replace(());
        }
        Ok(Json(sessions))
    })
    .await
    .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?
}
