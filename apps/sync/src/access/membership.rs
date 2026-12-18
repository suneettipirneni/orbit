//! A bearer secret proves possession. A certificate identifies who
//! authorized this credential verifier in the current enrollment.
//!
//! ```text
//! owner public key  ----> owner, desktop, or initial phone
//!          |
//!          +----> invitation public key ----> claimed device
//!                       (one-use)               (one verifier)
//! ```
//!
//! Every line is an Ed25519 signature. The owner key changes on rotation.
//! A device certificate is also bound to its invitation row. Both the
//! signature and the one-use claim must agree before data can leave.
//! Timeouts, revocation and account approval remain independent checks.

use super::{valid, Role};
use crate::log::storage_error;
use axum::http::StatusCode;
use ring::signature::{Ed25519KeyPair, KeyPair, UnparsedPublicKey, ED25519};
use rusqlite::{params, Connection, OptionalExtension};

pub(super) struct Authority(String);

struct Proof {
    delegate: String,
    signature: String,
    issuer: String,
}

impl Proof {
    fn load(db: &Connection, hash: &str) -> rusqlite::Result<Option<Self>> {
        db.prepare_cached("SELECT delegate,signature,issuer FROM certificates WHERE verifier=?1")?
            .query_row([hash], |r| {
                Ok(Self {
                    delegate: r.get(0)?,
                    signature: r.get(1)?,
                    issuer: r.get(2)?,
                })
            })
            .optional()
    }

    fn save(&self, db: &Connection, hash: &str) -> Result<(), StatusCode> {
        db.execute(
            "INSERT INTO certificates(verifier,delegate,signature,issuer) VALUES(?1,?2,?3,?4)",
            params![hash, self.delegate, self.signature, self.issuer],
        )
        .map_err(storage_error)?;
        Ok(())
    }
}

impl Authority {
    // Read the root once at startup. A host pin lives outside the backup,
    // so restoring an entire retired registry cannot change that decision.
    pub(super) fn load(
        db: Option<&Connection>,
    ) -> Result<Option<Self>, Box<dyn std::error::Error>> {
        let pin = std::env::var_os("ORBIT_MEMBERSHIP_KEY");
        if let Some(db) = db {
            let version: i64 = db.query_row("PRAGMA user_version", [], |r| r.get(0))?;
            if version != 0
                || db.table_exists(None, "membership_root")?
                || db.table_exists(None, "certificates")?
            {
                let root: String = db.query_row(
                    "SELECT generation FROM membership_root WHERE singleton=1",
                    [],
                    |r| r.get(0),
                )?;
                if version != 1
                    || !valid(&root)
                    || !db.table_exists(None, "certificates")?
                    || pin
                        .as_ref()
                        .is_some_and(|value| value.to_str() != Some(root.as_str()))
                {
                    return Err("Invalid or retired membership generation.".into());
                }
                return Ok(Some(Self(root)));
            }
        }
        if pin.is_some() {
            return Err("Pinned enrollment requires signed membership.".into());
        }
        Ok(None)
    }

    pub(super) fn verifies_statement(&self, message: &[u8], signature: &[u8]) -> bool {
        let Ok(bytes) = hex::decode(&self.0) else {
            return false;
        };
        UnparsedPublicKey::new(&ED25519, bytes)
            .verify(message, signature)
            .is_ok()
    }

    // Keep this canonical encoding aligned with pairing/membership.ts.
    // Each field is fixed vocabulary, lowercase hex, or empty.
    fn message(&self, role: Role, hash: &str, delegate: &str, issuer: &str) -> String {
        let role = match role {
            Role::Owner => "owner",
            Role::Invite => "invite",
            Role::Device => "device",
        };
        ["Orbit/membership/v1", &self.0, role, hash, delegate, issuer].join("\n")
    }

    fn verify(&self, key: &str, role: Role, hash: &str, proof: &Proof) -> bool {
        if proof.signature.len() != 128 {
            return false;
        }
        let (Ok(bytes), Ok(signature)) = (hex::decode(key), hex::decode(&proof.signature)) else {
            return false;
        };
        let message = self.message(role, hash, &proof.delegate, &proof.issuer);
        UnparsedPublicKey::new(&ED25519, bytes)
            .verify(message.as_bytes(), &signature)
            .is_ok()
    }

    pub(super) fn allows(&self, db: &Connection, hash: &str, role: Role) -> rusqlite::Result<bool> {
        let Some(proof) = Proof::load(db, hash)? else {
            return Ok(false);
        };
        if proof.issuer.is_empty() {
            return Ok(self.verify(&self.0, role, hash, &proof));
        }
        if !matches!(role, Role::Device) || !valid(&proof.issuer) || !proof.delegate.is_empty() {
            return Ok(false);
        }
        let Some(invite) = Proof::load(db, &proof.issuer)? else {
            return Ok(false);
        };
        // A spent invitation may have expired or been retired during
        // restore. The device has its own revocation and idle lifetime.
        let bound: bool = db
            .prepare_cached(
                "SELECT EXISTS(
                    SELECT 1 FROM grants
                    WHERE role='invite' AND verifier=?1 AND claimed=?2
                )",
            )?
            .query_row(params![proof.issuer, hash], |r| r.get(0))?;
        Ok(bound
            && invite.issuer.is_empty()
            && valid(&invite.delegate)
            && self.verify(&self.0, Role::Invite, &proof.issuer, &invite)
            && self.verify(&invite.delegate, role, hash, &proof))
    }

    pub(super) fn invite(
        &self,
        db: &Connection,
        hash: &str,
        delegate: String,
        signature: String,
    ) -> Result<(), StatusCode> {
        let proof = Proof {
            delegate,
            signature,
            issuer: String::new(),
        };
        if !valid(&proof.delegate) || !self.verify(&self.0, Role::Invite, hash, &proof) {
            return Err(StatusCode::UNAUTHORIZED);
        }
        proof.save(db, hash)
    }

    // The authenticated invitation token is a random 32-byte seed.
    // Only the claim request needs its private half. Persist the signature
    // in the same transaction that consumes the invitation.
    pub(super) fn bind(
        &self,
        db: &Connection,
        issuer: &str,
        hash: &str,
        key: &Ed25519KeyPair,
    ) -> Result<(), StatusCode> {
        let invite = Proof::load(db, issuer)
            .map_err(storage_error)?
            .ok_or(StatusCode::UNAUTHORIZED)?;
        if invite.delegate != hex::encode(key.public_key().as_ref())
            || !self
                .allows(db, issuer, Role::Invite)
                .map_err(storage_error)?
        {
            return Err(StatusCode::UNAUTHORIZED);
        }
        let message = self.message(Role::Device, hash, "", issuer);
        Proof {
            delegate: String::new(),
            issuer: issuer.to_owned(),
            signature: hex::encode(key.sign(message.as_bytes())),
        }
        .save(db, hash)
    }
}
