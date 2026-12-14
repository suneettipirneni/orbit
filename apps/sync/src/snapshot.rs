//! The owner publishes an immutable, encrypted seed alongside the log.
//! No directory listing or write API. Content hashes are over ciphertext,
//! keeping media names and plaintext hashes private to paired devices.
//!
//! The initial copy and incremental replay meet on the device. An object
//! request cannot advance the log or choose a local filename. Keep the
//! direct GET and inline media response on the same read path so both
//! enforce identical digest and size constraints.

use crate::protocol::valid_hex;
use axum::{extract::Path, http::StatusCode, Extension};
use std::{fs, path::PathBuf};

const MAX_OBJECT: u64 = 8 * 1024 * 1024;

pub async fn download(
    Extension(user): Extension<crate::access::Credential>,
    Extension(objects): Extension<PathBuf>,
    Path(id): Path<String>,
) -> Result<Vec<u8>, StatusCode> {
    tokio::task::spawn_blocking(move || user.authorized(|| read(&objects, &id)))
        .await
        .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?
}

pub fn read(objects: &std::path::Path, id: &str) -> Result<Vec<u8>, StatusCode> {
    if id.len() != 64 || !valid_hex(id) {
        return Err(StatusCode::NOT_FOUND);
    }
    let path = objects.join(id);
    let info = fs::symlink_metadata(&path).map_err(|_| StatusCode::NOT_FOUND)?;
    if !info.is_file() || !(28..=MAX_OBJECT).contains(&info.len()) {
        return Err(StatusCode::NOT_FOUND);
    }
    fs::read(path).map_err(|_| StatusCode::SERVICE_UNAVAILABLE)
}
