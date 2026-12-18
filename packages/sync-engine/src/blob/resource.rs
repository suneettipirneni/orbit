//! A file resource contains immutable objects named by ciphertext digest.
//! A history resource contains packets that must be replayed in order.
//! Both can use the same store. Only the history needs a log cursor.
//!
//! ```text
//! files    -> digest -> verified GET
//! history  -> cursor -> inline bytes or digest -> ordered replay
//! ```
//!
//! Names are trusted host configuration. A request can supply only an ID,
//! never a directory, database filename or inventory path.

use super::{digest, inventory, read_file, valid_id, BlobStore};
use std::{collections::BTreeSet, fs, io, path::Path, time::Duration};

#[derive(Clone, Copy)]
pub struct BlobFiles {
    pub directory: &'static str,
    pub inventory: &'static str,
    pub min_bytes: usize,
}

pub struct BlobHistory {
    pub database: &'static str,
    pub offload_from_bytes: usize,
    /// Total sealed bytes in one optional preview. Zero disables lookahead.
    /// Ordered delivery and the size of the original file are unaffected.
    pub preview_bytes: usize,
    pub preview_budget: Duration,
}

impl BlobFiles {
    /// Inspect only the declared flat directory. Use the same sorted list
    /// for publication and checksums so filesystem order cannot affect them.
    pub fn ids(&self, root: &Path) -> io::Result<BTreeSet<String>> {
        let folder = root.join(self.directory);
        if !folder.symlink_metadata()?.is_dir() {
            return Err(io::ErrorKind::InvalidData.into());
        }
        let mut ids = BTreeSet::new();
        for entry in fs::read_dir(folder)? {
            let name = entry?.file_name();
            let id = name
                .to_str()
                .filter(|id| valid_id(id))
                .ok_or(io::ErrorKind::InvalidData)?;
            ids.insert(id.to_owned());
        }
        Ok(ids)
    }

    fn checked(&self, bytes: Vec<u8>) -> io::Result<Vec<u8>> {
        if bytes.len() < self.min_bytes {
            return Err(io::ErrorKind::InvalidData.into());
        }
        Ok(bytes)
    }

    /// A device authenticates each download before installing it. Forward
    /// bounded local bytes so the device can distinguish a damaged chunk
    /// from one that hasn't been published yet.
    pub fn local(&self, root: &Path, id: &str) -> io::Result<Vec<u8>> {
        self.checked(read_file(&root.join(self.directory), id)?)
    }

    /// Publishing and backup have no downstream verifier. Refuse to copy
    /// a damaged file under a fresh ID that its manifest cannot reference.
    pub fn verified(&self, root: &Path, id: &str) -> io::Result<Vec<u8>> {
        let bytes = self.local(root, id)?;
        if digest(&bytes) != id {
            return Err(io::ErrorKind::InvalidData.into());
        }
        Ok(bytes)
    }

    pub async fn remote(&self, store: &BlobStore, id: &str) -> io::Result<Vec<u8>> {
        self.checked(store.get(id).await?)
    }

    /// Never advance the inventory after a partial upload. A retry writes
    /// the same digest keys and cannot forget previously published files.
    pub async fn publish(&self, root: &Path, store: &BlobStore) -> io::Result<()> {
        // Fail before any bucket traffic if another process is publishing.
        // A nonblocking lock keeps the async worker free while uploads run.
        let _publisher = inventory::lock(root, self.inventory)?;
        let ids = self.ids(root)?;
        // Reject an incomplete local copy before paying for any network
        // requests. Check again at commit since uploads can take minutes.
        inventory::check(root, self.inventory, &ids)?;
        for id in &ids {
            store.put_verified(self.verified(root, id)?).await?;
        }
        inventory::save(root, self.inventory, &ids)
    }

    /// None means the host has never published this resource. An empty
    /// set means every published file was verified locally by the caller.
    pub fn missing(
        &self,
        root: &Path,
        verified: &[String],
    ) -> io::Result<Option<BTreeSet<String>>> {
        let mut ids = inventory::read(root, self.inventory)?;
        if let Some(missing) = &mut ids {
            for id in verified {
                missing.remove(id);
            }
        }
        Ok(ids)
    }
}
