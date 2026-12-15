//! The server owns the ordered projection of each encrypted record.
//! These declarations describe portable fields. Each device owns the
//! physical tables. The relay only stores encrypted changes.
//!
//! Orders here are persistent. A phone may still have an unsent change
//! encoded with last year's field positions. Changing those positions
//! requires a new wire format and a reader for the previous format.

mod catalog;
mod sets;
mod study;

use crate::policies::COLLECTION;
use sync_engine::{
    blob::{BlobFiles, BlobHistory},
    schema::Schema,
};

pub fn schema() -> Result<Schema, String> {
    Schema::new(
        [
            study::cards(),
            study::notes(),
            study::revlog(),
            catalog::decks(),
            catalog::config(),
            catalog::library(),
            catalog::deck_config(),
            catalog::notetypes(),
            catalog::fields(),
            catalog::templates(),
            catalog::tags(),
            sets::orbit_sets(),
            sets::orbit_set_cards(),
            sets::orbit_resolutions(),
            study::graves(),
        ],
        COLLECTION,
    )
}

// These are storage resources, separate from binary columns inside a
// record. The same declarations govern live reads, publishing and backup.
// Changing the names would require migrating existing relay directories.
/// A new device starts from a snapshot, then follows the change logs.
/// The pairing writer encrypts the manifest and each file chunk separately.
/// The relay stores each under the SHA-256 digest of its encrypted bytes.
///
/// ```text
/// objects/<digest>       one encrypted manifest or chunk
/// blob-inventory.sha256  checksum + list of IDs published to the bucket
/// ```
///
/// The inventory lets backup fetch missing objects without decrypting the
/// manifest or listing unrelated files in the same bucket.
pub const SEED: BlobFiles = BlobFiles {
    directory: "objects",
    inventory: "blob-inventory.sha256",
    // apps/sync/pairing/objects.ts writes [12-byte nonce][ciphertext][16-byte tag].
    // Shorter objects are impossible. The device still has to verify the tag.
    min_bytes: 28,
};

pub const ATTACHMENTS: BlobHistory = BlobHistory {
    database: "media.sqlite",
    // Small packets stay inline so a page of deletions is one local read.
    offload_from_bytes: 32 * 1024,
    // At most one MiB of encrypted chunks can jump ahead of the cursor.
    // Larger attachments still arrive through normal ordered replay.
    preview_bytes: 1024 * 1024,
    preview_budget: std::time::Duration::from_millis(150),
};
