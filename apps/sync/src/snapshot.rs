//! Pairing publishes an immutable manifest and sealed chunks. Direct GETs
//! and inline media responses must use the same backend and access check.
//! The server has no public listing or upload route.

use crate::{access::Credential, schema::SEED};
use axum::{extract::Path, http::StatusCode, Extension};
use std::{env, io, path::PathBuf, time::Duration};
use sync_engine::blob::BlobStore;

#[derive(Clone)]
pub enum Objects {
    Local(PathBuf),
    Cloud(BlobStore),
}

impl Objects {
    pub fn open(root: &std::path::Path) -> Result<Self, &'static str> {
        let Some(url) = env::var_os("ORBIT_BLOB_URL") else {
            return Ok(Self::Local(root.to_owned()));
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
            Self::Local(root) => tokio::task::spawn_blocking(move || SEED.local(&root, &id))
                .await
                .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?,
            // The clients allow 15 seconds for a poll. Leave time for
            // the response even if the provider SDK keeps retrying.
            Self::Cloud(store) => {
                tokio::time::timeout(Duration::from_secs(10), SEED.remote(&store, &id))
                    .await
                    .unwrap_or_else(|_| Err(io::ErrorKind::TimedOut.into()))
            }
        };
        tokio::task::spawn_blocking(move || {
            user.authorized(|| {
                bytes.map_err(|e| match e.kind() {
                    io::ErrorKind::NotFound
                    | io::ErrorKind::InvalidInput
                    | io::ErrorKind::InvalidData => StatusCode::NOT_FOUND,
                    _ => StatusCode::BAD_GATEWAY,
                })
            })
        })
        .await
        .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?
    }
}

// One-shot host operation. The local copy stays available to the backup
// and restore tools. Retrying after a partial upload uses the same keys.
pub async fn publish(root: &std::path::Path) -> Result<(), Box<dyn std::error::Error>> {
    let Objects::Cloud(store) = Objects::open(root)? else {
        return Err("Set ORBIT_BLOB_URL before publishing.".into());
    };
    SEED.publish(root, &store).await.map_err(|_| {
        "Cannot publish blobs or save blob inventory. Check storage access and the local seed."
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
