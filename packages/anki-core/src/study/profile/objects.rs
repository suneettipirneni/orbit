//! Sealed objects are addressed by ciphertext digest. File digests and
//! names only occur inside the encrypted manifest.
use super::files::{self, Checked};
use crate::media::{crypto, seed_chunk};
use ring::{aead, digest};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    fs,
    io::{Read, Write},
    path::Path,
};

const LIMIT: usize = 8 * 1024 * 1024;

#[derive(Serialize, Deserialize)]
pub(super) struct Entry {
    pub name: String,
    pub size: u64,
    sha256: String,
    pub chunks: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    background: Option<bool>,
}

impl Entry {
    pub fn deferred(&self) -> bool {
        self.background == Some(true)
    }

    pub fn validate(&self) -> Checked<()> {
        if !files::filename(&self.name)
            || !crypto::valid_digest(&self.sha256)
            || self.chunks.iter().any(|id| !crypto::valid_digest(id))
            || self.chunks.is_empty() != (self.size == 0)
            || self.deferred() && (self.name.starts_with('.') || self.size == 0)
        {
            return Err("Invalid snapshot entry.".into());
        }
        Ok(())
    }

    pub fn install(&self, folder: &Path, cache: &Path, secret: &[u8]) -> Checked<()> {
        // Reserve deferred names too, to catch case and Unicode collisions.
        let mut file = files::create(&folder.join(&self.name))?;
        if self.deferred() {
            return Ok(());
        }
        let mut hash = digest::Context::new(&digest::SHA256);
        let mut remaining = self.size;
        for id in &self.chunks {
            let bytes = read(cache, id).ok_or("Missing snapshot object.")?;
            let plain = seed_chunk::decrypt(bytes, id, secret, seed_chunk::CHUNK)?;
            remaining = remaining
                .checked_sub(plain.len() as u64)
                .ok_or("Unexpected snapshot size.")?;
            hash.update(&plain);
            file.write_all(&plain)?;
        }
        if remaining != 0 || hex::encode(hash.finish()) != self.sha256 {
            return Err("The downloaded file did not match the snapshot.".into());
        }
        file.sync_all()?;
        Ok(())
    }
}

pub(super) fn read(cache: &Path, id: &str) -> Option<Vec<u8>> {
    if !crypto::valid_digest(id) {
        return None;
    }
    let path = cache.join(id);
    let meta = path.symlink_metadata().ok()?;
    if !meta.is_file() || !(29..=LIMIT as u64).contains(&meta.len()) {
        return None;
    }
    let mut bytes = Vec::new();
    files::open_file(&path)
        .ok()?
        .take(LIMIT as u64 + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    (crypto::digest(&bytes) == id).then_some(bytes)
}

pub(super) fn inventory(folder: &Path, media: &[Entry]) -> Checked<()> {
    let journal = folder.join("orbit-media");
    fs::create_dir(&journal)?;
    let entries: Vec<Value> = media
        .iter()
        .map(|file| {
            let mut row = json!({"name":file.name,"sha256":file.sha256});
            if file.size > 0 {
                // Installed bytes are recoverable after deletion. They must
                // never be interpreted as a pending download on restart.
                row[if file.deferred() {
                    "chunks"
                } else {
                    "recoveryChunks"
                }] = json!(file.chunks);
                row["size"] = json!(file.size);
            }
            row
        })
        .collect();
    files::write_new(&journal.join("seed.json"), &serde_json::to_vec(&entries)?)
}

pub(super) struct Writer<'a> {
    pub directory: &'a Path,
    pub secret: &'a [u8],
    pub ids: Vec<String>,
}

impl Writer<'_> {
    pub fn put(&mut self, mut bytes: Vec<u8>, domain: &[u8]) -> Checked<String> {
        if bytes.len() > LIMIT - 28 {
            return Err("Snapshot exceeds the server’s size limit.".into());
        }
        let nonce = crypto::random()?;
        let key = aead::UnboundKey::new(&aead::AES_256_GCM, self.secret)
            .map_err(|_| "Invalid seed key.")?;
        aead::LessSafeKey::new(key)
            .seal_in_place_append_tag(
                aead::Nonce::assume_unique_for_key(nonce),
                aead::Aad::from(domain),
                &mut bytes,
            )
            .map_err(|_| "Snapshot encryption failed.")?;
        let sealed = [nonce.as_slice(), &bytes].concat();
        let id = crypto::digest(&sealed);
        files::write_new(&self.directory.join(&id), &sealed)?;
        self.ids.push(id.clone());
        Ok(id)
    }

    pub fn store(&mut self, path: &Path) -> Checked<Entry> {
        let name = path
            .file_name()
            .and_then(|s| s.to_str())
            .ok_or("Invalid filename.")?;
        if !files::filename(name) || !path.symlink_metadata()?.is_file() {
            return Err("Unsupported item in collection.media.".into());
        }
        let mut file = files::open_file(path)?;
        let mut hash = digest::Context::new(&digest::SHA256);
        let mut chunks = Vec::new();
        let mut size = 0;
        loop {
            let mut part = Vec::new();
            (&mut file).take(1024 * 1024).read_to_end(&mut part)?;
            if part.is_empty() {
                break;
            }
            size += part.len() as u64;
            hash.update(&part);
            chunks.push(self.put(part, seed_chunk::CHUNK)?);
        }
        Ok(Entry {
            name: name.into(),
            size,
            sha256: hex::encode(hash.finish()),
            chunks,
            background: None,
        })
    }
}

// The desktop publisher also uses this writer, on Node's native worker
// pool. Large files are streamed in Rust and never cross the JS bridge.
pub(super) fn write(directory: &Path, secret: &str, source: Source) -> Checked<Value> {
    files::directory(directory)?;
    let key = hex::decode(secret)?;
    if key.len() != 32 {
        return Err("Invalid seed key.".into());
    }
    let mut writer = Writer {
        directory,
        secret: &key,
        ids: Vec::new(),
    };
    Ok(match source {
        Source::File(path) => json!(writer.store(&path)?),
        Source::Manifest(json) => json!(writer.put(json.into_bytes(), seed_chunk::MANIFEST)?),
    })
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum Source {
    File(std::path::PathBuf),
    Manifest(String),
}
