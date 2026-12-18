//! Immutable, content-addressed objects. The caller encrypts and chunks
//! files first. The provider sees a digest of ciphertext, never a filename.
//!
//! ```text
//! publish sealed bytes -> SHA-256 -> bucket/prefix/<digest>
//! request digest       -> bounded GET -> check digest -> caller decrypts
//! ```
//!
//! The caller owns the manifest and the log. A successful GET is not a
//! receipt for any log position. A retry of the same bytes has the same key.

mod inventory;
mod resource;
mod source;
pub use resource::{BlobFiles, BlobHistory};
pub use source::BlobSource;

use crate::protocol::valid_hex;
use object_store::{path::Path, ObjectStore, ObjectStoreExt};
use sha2::{Digest, Sha256};
use std::{
    io::{self, Read},
    path::Path as Directory,
    sync::Arc,
};
use url::Url;

pub const LIMIT: usize = 8 * 1024 * 1024;

pub fn valid_id(id: &str) -> bool {
    id.len() == 64 && valid_hex(id)
}

pub fn digest(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}

// Check the name before joining it to the trusted root. Bound the read
// itself too, since a file can grow after the metadata check.
pub fn read_file(root: &Directory, id: &str) -> io::Result<Vec<u8>> {
    if !valid_id(id) {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    let path = root.join(id);
    let info = path.symlink_metadata()?;
    if !info.is_file() {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let mut bytes = Vec::new();
    std::fs::File::open(path)?
        .take((LIMIT + 1) as u64)
        .read_to_end(&mut bytes)?;
    if bytes.len() > LIMIT {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(bytes)
}

#[derive(Clone)]
pub struct BlobStore {
    store: Arc<dyn ObjectStore>,
    prefix: Path,
}

impl BlobStore {
    /// Supply an SDK store directly for custom providers or in-memory tests.
    pub fn new(store: Arc<dyn ObjectStore>, prefix: Path) -> Self {
        Self { store, prefix }
    }

    /// Only the host configures a provider. Never parse a client-supplied
    /// address or forward provider diagnostics containing credentials.
    pub fn cloud(
        url: &str,
        options: impl IntoIterator<Item = (String, String)>,
    ) -> Result<Self, &'static str> {
        let bad = "Invalid blob storage configuration.";
        let url = Url::parse(url).map_err(|_| bad)?;
        if !matches!(url.scheme(), "s3" | "gs" | "az")
            || !url.username().is_empty()
            || url.password().is_some()
            || url.query().is_some()
            || url.fragment().is_some()
        {
            return Err(bad);
        }
        let (store, prefix) = object_store::parse_url_opts(&url, options).map_err(|_| bad)?;
        Ok(Self::new(store.into(), prefix))
    }

    pub async fn put(&self, bytes: Vec<u8>) -> io::Result<String> {
        if bytes.len() > LIMIT {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        let id = digest(&bytes);
        self.store
            .put(&self.prefix.clone().join(id.as_str()), bytes.into())
            .await?;
        Ok(id)
    }

    /// A successful PUT alone cannot prove that readers can retrieve the
    /// same bytes. Before recording a durable reference, use the normal
    /// download path to verify the digest and read permissions.
    pub(crate) async fn put_verified(&self, bytes: Vec<u8>) -> io::Result<String> {
        let id = self.put(bytes).await?;
        self.get(&id).await?;
        Ok(id)
    }

    pub async fn get(&self, id: &str) -> io::Result<Vec<u8>> {
        if !valid_id(id) {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        let result = self.store.get(&self.prefix.clone().join(id)).await?;
        if result.meta.size > LIMIT as u64 {
            return Err(io::ErrorKind::InvalidData.into());
        }
        let bytes = result.bytes().await?;
        if digest(&bytes) != id {
            return Err(io::ErrorKind::InvalidData.into());
        }
        Ok(bytes.to_vec())
    }
}
