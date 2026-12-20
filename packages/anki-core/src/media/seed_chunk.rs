//! The platform downloads one sealed object into the private journal.
//! Neither a media filename nor the decryption key enters a relay request.
//!
//! The object ID identifies encrypted bytes in the initial snapshot. The
//! device can check that it received the expected object before opening it.
//! The resulting plaintext may be only part of a file. Write it at the last
//! saved offset and leave final publication to the installer. A partial
//! file must never become visible to a review card.

use super::{crypto, state::Store, Result};
use ring::aead;
use std::fs;

pub fn open(store: &Store, id: &str, secret: &str) -> Result<Vec<u8>> {
    let path = store.private.join("seed.chunk");
    let meta = path.symlink_metadata()?;
    if !meta.is_file() || !(29..=8 * 1024 * 1024).contains(&meta.len()) {
        return Err("Invalid initial object.".into());
    }
    decrypt(fs::read(path)?, id, &hex::decode(secret)?, CHUNK)
}

pub(crate) const CHUNK: &[u8] = b"Orbit/seed/v1/chunk";
pub(crate) const MANIFEST: &[u8] = b"Orbit/seed/v1/manifest";

// Pairing and background downloads use the same sealed object format.
pub(crate) fn decrypt(
    mut bytes: Vec<u8>,
    id: &str,
    secret: &[u8],
    domain: &[u8],
) -> Result<Vec<u8>> {
    if !(29..=8 * 1024 * 1024).contains(&bytes.len()) || crypto::digest(&bytes) != id {
        return Err("Corrupt initial object.".into());
    }
    let key = aead::UnboundKey::new(&aead::AES_256_GCM, secret).map_err(|_| "Invalid seed key.")?;
    let nonce =
        aead::Nonce::try_assume_unique_for_key(&bytes[..12]).map_err(|_| "Invalid seed nonce.")?;
    let plain = aead::LessSafeKey::new(key)
        .open_in_place(nonce, aead::Aad::from(domain), &mut bytes[12..])
        .map_err(|_| "Initial object authentication failed.")?;
    Ok(plain.to_vec())
}
