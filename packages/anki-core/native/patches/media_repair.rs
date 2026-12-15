//! A media rename crosses two storage systems. SQLite can undo the
//! reference edit, but it cannot undo a deletion from collection.media.
//!
//!   create safe copy -> rewrite notes -> seal jobs + outbox -> commit
//!          |                    |              |                  |
//!          +--------------------+--------------+                  v
//!                   error: keep both names             retire old names
//!
//! If the app quits before cleanup, the next media check can find the
//! original and derive the same destination. This matters for collisions:
//! deleting "star*.png" before commit loses the information that its new
//! name is "star-<hash>.png", not the unrelated existing "star.png".

use std::collections::HashMap;
use std::fs;
use std::path::Path;

use super::files::sha1_of_file;

/// Cleanup must never report a transaction failure after commit. A
/// missing, changed or unreadable file can wait for the next check.
/// Recheck both regular files because the user can edit the media folder
/// while the database is saving. On a case-insensitive volume two names
/// can refer to the same file, so never remove an alias of the new name.
pub(super) fn retire_originals(folder: &Path, renamed: HashMap<String, String>) {
    for (old, new) in renamed {
        let original = folder.join(old);
        let replacement = folder.join(new);
        if !original.symlink_metadata().is_ok_and(|m| m.is_file())
            || !replacement.symlink_metadata().is_ok_and(|m| m.is_file())
            || !matches!(same_file::is_same_file(&original, &replacement), Ok(false))
        {
            continue;
        }
        // Use Anki's streaming checksum, the same one it uses to
        // distinguish two files that want the same normalized name.
        let Ok(expected) = sha1_of_file(&replacement) else {
            continue;
        };
        if sha1_of_file(&original).is_ok_and(|actual| actual == expected) {
            let _ = fs::remove_file(original);
        }
    }
}
