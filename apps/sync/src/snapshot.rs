//! Pairing publishes an immutable manifest and sealed chunks. Direct GETs
//! and inline media responses must use the same backend and access check.
//! The server has no public listing or upload route.

use crate::access::Credential;
use axum::{extract::Path, http::StatusCode, Extension};
use std::{env, fs, io, path::PathBuf, time::Duration};
use sync_engine::blob::{self, BlobStore};

#[derive(Clone)]
pub enum Objects {
    Local(PathBuf),
    Cloud(BlobStore),
}

impl Objects {
    pub fn open(root: &std::path::Path) -> Result<Self, &'static str> {
        let Some(url) = env::var_os("ORBIT_BLOB_URL") else {
            return Ok(Self::Local(root.join("objects")));
        };
        let url = url.to_str().ok_or("Invalid blob URL.")?;
        // Only pass settings for the selected provider to its SDK.
        let prefix = match url.split_once(':').map(|v| v.0) {
            Some("s3") => "AWS_",
            Some("gs") => "GOOGLE_",
            Some("az") => "AZURE_",
            _ => return Err("Expected s3://, gs:// or az:// in ORBIT_BLOB_URL."),
        };
        let config = env::vars_os().filter_map(|(key, value)| {
            let key = key.into_string().ok()?;
            if !key.starts_with(prefix) {
                return None;
            }
            Some((key, value.into_string().ok()?))
        });
        BlobStore::cloud(url, config).map(Self::Cloud)
    }

    pub async fn read(self, user: Credential, id: String) -> Result<Vec<u8>, StatusCode> {
        // A slow bucket must not block revocation. Authentication ran
        // before routing. Check again before returning any bytes.
        let bytes = match self {
            Self::Local(root) => tokio::task::spawn_blocking(move || blob::read_file(&root, &id))
                .await
                .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?,
            // The clients allow 15 seconds for a poll. Leave time for
            // the response even if the provider SDK keeps retrying.
            Self::Cloud(store) => tokio::time::timeout(Duration::from_secs(10), store.get(&id))
                .await
                .unwrap_or_else(|_| Err(io::ErrorKind::TimedOut.into())),
        };
        tokio::task::spawn_blocking(move || {
            user.authorized(|| {
                let bytes = bytes.map_err(|e| match e.kind() {
                    io::ErrorKind::NotFound
                    | io::ErrorKind::InvalidInput
                    | io::ErrorKind::InvalidData => StatusCode::NOT_FOUND,
                    _ => StatusCode::BAD_GATEWAY,
                })?;
                // Even an empty encrypted file needs a nonce and an authentication tag.
                if bytes.len() < 28 {
                    return Err(StatusCode::NOT_FOUND);
                }
                Ok(bytes)
            })
        })
        .await
        .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?
    }
}

// Publication and backup use the same admission rule. Never copy a
// damaged chunk under a new digest that the manifest cannot reference.
pub fn verified(root: &std::path::Path, id: &str) -> Result<Vec<u8>, &'static str> {
    let bytes = blob::read_file(root, id).map_err(|_| "Unreadable seed object.")?;
    if bytes.len() < 28 || blob::digest(&bytes) != id {
        return Err("Damaged seed object.");
    }
    Ok(bytes)
}

// One-shot host operation. The local copy stays available to the backup
// and restore tools. Retrying after a partial upload uses the same keys.
pub async fn publish(root: &std::path::Path) -> Result<(), Box<dyn std::error::Error>> {
    let Objects::Cloud(store) = Objects::open(root)? else {
        return Err("Set ORBIT_BLOB_URL before publishing.".into());
    };
    let folder = root.join("objects");
    if !folder.symlink_metadata()?.is_dir() {
        return Err("Expected a real object directory.".into());
    }
    let mut published = std::collections::BTreeSet::new();
    for entry in fs::read_dir(&folder)? {
        let id = entry?
            .file_name()
            .into_string()
            .map_err(|_| "Invalid object ID.")?;
        let bytes = verified(&folder, &id)?;
        published.insert(store.put(bytes).await.map_err(|_| "Blob upload failed.")?);
    }
    blob::inventory::save(root, &published).map_err(|_| {
        "Cannot save blob inventory. Check permissions and restore any missing seed files."
    })?;
    Ok(())
}

pub async fn download(
    Extension(user): Extension<Credential>,
    Extension(objects): Extension<Objects>,
    Path(id): Path<String>,
) -> Result<Vec<u8>, StatusCode> {
    objects.read(user, id).await
}
