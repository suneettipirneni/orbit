//! A host selects one source at startup. A request supplies only an opaque
//! digest. In particular a failed cloud read cannot silently fall back to
//! a stale file left in the local publication directory.

use super::{BlobFiles, BlobHistory, BlobStore};
use crate::{log::PendingPage, protocol::Page};
use http::StatusCode;
use std::{
    env, io,
    path::{Path, PathBuf},
    time::Duration,
};

#[derive(Clone)]
pub enum BlobSource {
    Local(PathBuf),
    Cloud(BlobStore),
}

impl BlobSource {
    /// The host owns the setting name. The engine knows which SDK options
    /// belong to the chosen provider. An invalid setting must fail startup
    /// because a local-only relay cannot serve previously offloaded pages.
    pub fn from_env(root: &Path, setting: &str) -> Result<Self, &'static str> {
        match env::var(setting) {
            Err(env::VarError::NotPresent) => Ok(Self::Local(root.to_owned())),
            Err(env::VarError::NotUnicode(_)) => Err("Invalid blob URL."),
            Ok(url) => Self::cloud(&url, env::vars_os()),
        }
    }

    fn cloud(
        url: &str,
        vars: impl Iterator<Item = (std::ffi::OsString, std::ffi::OsString)>,
    ) -> Result<Self, &'static str> {
        let prefix = match url.split_once(':').map(|v| v.0) {
            Some("s3") => "AWS_",
            Some("gs") => "GOOGLE_",
            Some("az") => "AZURE_",
            _ => return Err("Expected an s3://, gs:// or az:// blob URL."),
        };
        let config = vars.filter_map(|(key, value)| {
            let key = key.into_string().ok()?;
            if !key.starts_with(prefix) {
                return None;
            }
            Some((key, value.into_string().ok()?))
        });
        BlobStore::cloud(url, config).map(Self::Cloud)
    }

    /// Disk reads run outside the async executor. The caller chooses a
    /// cloud deadline short enough to leave time to recheck permissions.
    pub async fn read(
        self,
        files: BlobFiles,
        id: String,
        deadline: Duration,
    ) -> io::Result<Vec<u8>> {
        match self {
            Self::Local(root) => tokio::task::spawn_blocking(move || files.local(&root, &id))
                .await
                .map_err(io::Error::other)?,
            Self::Cloud(store) => tokio::time::timeout(deadline, files.remote(&store, &id))
                .await
                .map_err(|_| io::ErrorKind::TimedOut)?,
        }
    }

    /// Called only for a page containing external references. Ordered
    /// entries must all arrive. Optional previews have their own smaller
    /// budget so the next page cannot hold up the one already requested.
    pub async fn resolve(
        &self,
        history: &BlobHistory,
        page: PendingPage,
        deadline: Duration,
    ) -> Result<Page, StatusCode> {
        let Self::Cloud(store) = self else {
            return Err(StatusCode::SERVICE_UNAVAILABLE);
        };
        tokio::time::timeout(deadline, page.resolve(store, history.preview_budget))
            .await
            .map_err(|_| StatusCode::BAD_GATEWAY)?
    }
}
