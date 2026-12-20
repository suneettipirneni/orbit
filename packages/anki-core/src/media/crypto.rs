//! A separate key and authenticated domain prevent a collection operation
//! from being replayed as a media packet, even by an untrusted relay.
//!
//! A transfer groups the pieces of one version of a file. Each packet
//! carries enough encrypted information to tell which transfer it belongs
//! to and where it fits. Authenticate that information before letting it
//! influence a local path or offset. A public packet ID only helps match
//! retries. It cannot vouch for the contents of the packet.

use super::Result;
use ring::{
    aead, digest, hmac,
    rand::{SecureRandom, SystemRandom},
};
use serde::{Deserialize, Serialize};

pub const CHUNK: usize = 120 * 1024;
const DOMAIN: &[u8] = b"Orbit/media/v1";

#[derive(Serialize, Deserialize)]
pub struct Packet {
    pub id: String,
    pub body: String,
}

#[derive(Serialize, Deserialize)]
pub struct Header {
    pub transfer: String,
    pub name: String,
    pub base: String,
    pub hash: String,
    pub size: u64,
    pub offset: u64,
}

pub fn valid_digest(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|c| c.is_ascii_digit() || matches!(c, b'a'..=b'f'))
}

pub fn digest(bytes: &[u8]) -> String {
    hex::encode(digest::digest(&digest::SHA256, bytes))
}
pub fn random() -> Result<[u8; 12]> {
    let mut bytes = [0; 12];
    SystemRandom::new()
        .fill(&mut bytes)
        .map_err(|_| "Media randomness unavailable.")?;
    Ok(bytes)
}
pub fn media_key(secret: &str) -> Result<aead::LessSafeKey> {
    let bytes = hex::decode(secret)?;
    if bytes.len() != 32 {
        return Err("Invalid media key.".into());
    }
    let derived = hmac::sign(&hmac::Key::new(hmac::HMAC_SHA256, &bytes), DOMAIN);
    let key = aead::UnboundKey::new(&aead::AES_256_GCM, derived.as_ref())
        .map_err(|_| "Invalid media key.")?;
    Ok(aead::LessSafeKey::new(key))
}

pub fn seal(key: &aead::LessSafeKey, header: &Header, chunk: &[u8]) -> Result<Packet> {
    let id = random()?;
    // JSON escapes newlines in names. A delimiter keeps bytes binary until
    // the final wire encoding, avoiding an extra base64 payload in memory.
    let mut body = serde_json::to_vec(header)?;
    body.push(b'\n');
    body.extend_from_slice(chunk);
    key.seal_in_place_append_tag(
        aead::Nonce::assume_unique_for_key(id),
        aead::Aad::from(DOMAIN),
        &mut body,
    )
    .map_err(|_| "Media encryption failed.")?;
    Ok(Packet {
        id: hex::encode(id),
        body: hex::encode(body),
    })
}

pub fn open(key: &aead::LessSafeKey, packet: &Packet) -> Result<(Header, Vec<u8>)> {
    let nonce = hex::decode(&packet.id)?;
    if packet.id != hex::encode(&nonce) || packet.body.len() > 2 * (CHUNK + 4096) {
        return Err("Invalid media envelope.".into());
    }
    let nonce =
        aead::Nonce::try_assume_unique_for_key(&nonce).map_err(|_| "Invalid media nonce.")?;
    let mut bytes = hex::decode(&packet.body)?;
    let result = key
        .open_in_place(nonce, aead::Aad::from(DOMAIN), &mut bytes)
        .map_err(|_| "Media authentication failed.")?;
    let split = result
        .iter()
        .position(|b| *b == b'\n')
        .ok_or("Missing media header.")?;
    let header: Header = serde_json::from_slice(&result[..split])?;
    let data = &result[split + 1..];
    let hash_ok = |s: &str| s.is_empty() || valid_digest(s);
    if !super::valid_name(&header.name)
        || !hash_ok(&header.hash)
        || !hash_ok(&header.base)
        || header.transfer.len() != 24
        || hex::decode(&header.transfer).is_err()
        || header.size > i64::MAX as u64
        || (header.hash.is_empty() && header.size != 0)
        || header.offset > header.size
        || (header.offset != 0 && header.offset == header.size)
        || data.len() as u64 != (header.size - header.offset).min(CHUNK as u64)
    {
        return Err("Invalid media header.".into());
    }
    Ok((header, data.to_vec()))
}
