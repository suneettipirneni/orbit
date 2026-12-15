//! Pairing publishes an immutable manifest and sealed chunks. Direct GETs
//! and inline media responses must use the same backend and access check.
//! The server has no public listing or upload route.

use crate::{access::Credential, schema::SEED};
use axum::{extract::Path, http::StatusCode, Extension};
use std::{io, time::Duration};
pub use sync_engine::blob::BlobSource as Objects;

// Clients allow 15 seconds per poll. Reserve time for authorization and delivery.
pub const CLOUD_TIMEOUT: Duration = Duration::from_secs(10);

pub fn open(root: &std::path::Path) -> Result<Objects, &'static str> {
    Objects::from_env(root, "ORBIT_BLOB_URL")
}

pub async fn read(objects: Objects, user: Credential, id: String) -> Result<Vec<u8>, StatusCode> {
    // Never hold the access lock during a download. A revocation that
    // arrived while we waited must take effect before bytes leave the relay.
    let bytes = objects.read(SEED, id, CLOUD_TIMEOUT).await;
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

// One-shot host operation. The local copy stays available to the backup
// and restore tools. Retrying after a partial upload uses the same keys.
pub async fn publish(root: &std::path::Path) -> Result<(), Box<dyn std::error::Error>> {
    let Objects::Cloud(store) = open(root)? else {
        return Err("Set ORBIT_BLOB_URL before publishing.".into());
    };
    SEED.publish(root, &store).await.map_err(|error| {
        if error.kind() == io::ErrorKind::WouldBlock {
            return "Another publisher is updating the blob inventory. Retry after it finishes.";
        }
        "Cannot publish blobs or save blob inventory. Check storage access and the local seed."
    })?;
    Ok(())
}

pub async fn download(
    Extension(user): Extension<Credential>,
    Extension(objects): Extension<Objects>,
    Path(id): Path<String>,
) -> Result<Vec<u8>, StatusCode> {
    read(objects, user, id).await
}
