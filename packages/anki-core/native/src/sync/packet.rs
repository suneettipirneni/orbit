//! A write set is the list of things this edit changes. Each appears
//! as a token so the server can compare two edits without seeing card
//! text. Additional authenticated data (AAD) means the header stays
//! readable, but changing it invalidates the encrypted packet.
//!
//! The relay compares visible version claims. A recipient must establish
//! both that the header traveled with these exact bytes and that it names
//! the resources actually changed inside the envelope.
//!
//! ```text
//! claims + schema context -> authenticated data
//! row changes             -> encrypted payload
//! open -> check authentication -> verify claims -> reconcile
//! ```
//!
//! A valid envelope can still describe an invalid collection operation.
//! Keep row validation and version checks on the receiving path too.

use super::{review_decks, review_packet, review_time, rows::Change, versions};
use ring::{
    aead,
    rand::{SecureRandom, SystemRandom},
};
use rusqlite::{Connection, Error::InvalidQuery, Result};
use serde::{Deserialize, Serialize};

#[derive(Deserialize, Serialize)]
pub(super) struct Packet {
    pub(super) id: String,
    pub(super) body: String,
}

pub(super) fn secret(db: &Connection) -> Result<Vec<u8>> {
    db.query_row("SELECT secret FROM orbit_local", [], |r| r.get(0))
}

fn key(bytes: &[u8]) -> Result<aead::LessSafeKey> {
    Ok(aead::LessSafeKey::new(
        aead::UnboundKey::new(&aead::AES_256_GCM, bytes).map_err(|_| InvalidQuery)?,
    ))
}

fn aad(header: &str) -> aead::Aad<Vec<u8>> {
    aead::Aad::from([&b"Orbit/changes/v1/anki18"[..], header.as_bytes()].concat())
}

// A fresh random 96-bit nonce identifies each immutable operation. Retries
// always resend the already sealed bytes, even after process death.
pub(super) fn seal(
    db: &Connection,
    changed: &mut [Change],
    intent: super::rollover::Intent,
) -> Result<Packet> {
    // Keep the projection version inside the authenticated ciphertext.
    // Old builds must stop before applying a new review with old rules.
    let mut id = [0; 12];
    SystemRandom::new()
        .fill(&mut id)
        .map_err(|_| InvalidQuery)?;
    let mut body = versions::propose(db, &hex::encode(id), changed, intent)?;
    let mut bytes = Vec::new();
    if body.starts_with(versions::LAYOUT) {
        super::field_labels::encode(db, changed, &mut bytes)?;
    }
    // Historical note writes have no identity claim. Mark new ones so
    // replay always verifies the exact write set the server received.
    if versions::tracks_guids(changed) {
        bytes.push(b'G');
    }
    let projected = review_time::eligible(changed);
    if projected {
        bytes.push(b'R');
    }
    let compact = review_decks::compact(changed, projected);
    let packed = if projected && !compact {
        review_packet::encode(changed)
    } else {
        None
    };
    if let Some(payload) = packed {
        bytes.push(b'P');
        bytes.extend_from_slice(&payload);
    } else {
        if compact {
            bytes.push(b'D');
        }
        serde_json::to_writer(&mut bytes, changed).map_err(|_| InvalidQuery)?;
    }
    key(&secret(db)?)?
        .seal_in_place_append_tag(
            aead::Nonce::assume_unique_for_key(id),
            aad(&body),
            &mut bytes,
        )
        .map_err(|_| InvalidQuery)?;
    body.push_str(&hex::encode(bytes));
    Ok(Packet {
        id: hex::encode(id),
        body,
    })
}

pub(super) fn decrypt(db: &Connection, packet: &Packet) -> Result<Vec<Change>> {
    Ok(open(&secret(db)?, packet)?.changes)
}

pub(super) struct Payload {
    pub labels: super::field_labels::Labels,
    pub changes: Vec<Change>,
    pub projected: bool,
    pub tracks_guids: bool,
}

pub(super) fn open(secret: &[u8], packet: &Packet) -> Result<Payload> {
    let id = hex::decode(&packet.id).map_err(|_| InvalidQuery)?;
    if packet.id != hex::encode(&id) {
        return Err(InvalidQuery);
    }
    let (header, ciphertext) = versions::split(&packet.body)?;
    let mut bytes = hex::decode(ciphertext).map_err(|_| InvalidQuery)?;
    let nonce = aead::Nonce::try_assume_unique_for_key(&id).map_err(|_| InvalidQuery)?;
    let data = key(secret)?
        .open_in_place(nonce, aad(header), &mut bytes)
        .map_err(|_| InvalidQuery)?;
    let (labels, data) = super::field_labels::decode(data, header.starts_with(versions::LAYOUT))?;
    let tracks_guids = data.starts_with(b"G");
    let data = data.strip_prefix(b"G").unwrap_or(data);
    let projected = data.starts_with(b"R");
    let data = data.strip_prefix(b"R").unwrap_or(data);
    let compact = data.starts_with(b"D");
    let payload = data.strip_prefix(b"D").unwrap_or(data);
    let changes: Vec<Change> = if let Some(packed) = payload.strip_prefix(b"P") {
        if !projected || compact || tracks_guids || header.is_empty() {
            return Err(InvalidQuery);
        }
        review_packet::decode(packed)?
    } else {
        serde_json::from_slice(payload).map_err(|_| InvalidQuery)?
    };
    review_decks::validate(&changes, projected, compact)?;
    if projected && !review_time::eligible(&changes) {
        return Err(InvalidQuery);
    }
    if tracks_guids && (header.is_empty() || !versions::tracks_guids(&changes)) {
        return Err(InvalidQuery);
    }
    Ok(Payload {
        labels,
        changes,
        projected,
        tracks_guids,
    })
}
