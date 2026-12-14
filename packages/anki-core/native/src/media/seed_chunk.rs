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
use std::{
    fs::{self, OpenOptions},
    io::{Seek, SeekFrom, Write},
    path::Path,
};

pub fn open(store: &Store, id: &str, secret: &str) -> Result<Vec<u8>> {
    let path = store.private.join("seed.chunk");
    let meta = path.symlink_metadata()?;
    if !meta.is_file() || !(29..=8 * 1024 * 1024).contains(&meta.len()) {
        return Err("Invalid initial object.".into());
    }
    let mut bytes = fs::read(path)?;
    if bytes.len() < 29 || crypto::digest(&bytes) != id {
        return Err("Corrupt initial object.".into());
    }
    let key = aead::UnboundKey::new(&aead::AES_256_GCM, &hex::decode(secret)?)
        .map_err(|_| "Invalid seed key.")?;
    let nonce =
        aead::Nonce::try_assume_unique_for_key(&bytes[..12]).map_err(|_| "Invalid seed nonce.")?;
    let plain = aead::LessSafeKey::new(key)
        .open_in_place(
            nonce,
            aead::Aad::from(b"Orbit/seed/v1/chunk"),
            &mut bytes[12..],
        )
        .map_err(|_| "Initial object authentication failed.")?;
    Ok(plain.to_vec())
}

pub fn append(path: &Path, offset: u64, bytes: &[u8]) -> Result<()> {
    // File writes lead the SQLite checkpoint. Replaying a chunk after a
    // crash truncates just the uncommitted suffix at that boundary.
    let mut file = OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(false)
        .open(path)?;
    if file.metadata()?.len() < offset {
        return Err("Missing initial media prefix.".into());
    }
    file.set_len(offset)?;
    file.seek(SeekFrom::Start(offset))?;
    file.write_all(bytes)?;
    file.sync_all()?;
    Ok(())
}
