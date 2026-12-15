//! The owner sees decrypted study data. The host only sees signed object
//! names and a receipt. Require both kinds of evidence before publishing.
//!
//!   signed floor  --> enrollment key + complete snapshot inventory
//!                 --> exact cursor and checkpoint in the packed log
//!                 --> move older packet bodies to recovery objects
//!
//! The restore already verified the SHA-256 of every copied object. This
//! second check detects an incomplete upload even if the backup itself
//! was correctly sealed after the incomplete upload.

use super::{files, Result};
use crate::{access, log::Log, protocol::valid_hex};
use rusqlite::Connection;
use std::{io::Read, path::Path};

pub(super) fn apply(
    copy: &mut Connection,
    grants: &Connection,
    objects: &Path,
    file: &Path,
) -> Result<()> {
    const MAX: u64 = 32 * 1024 * 1024;
    let mut data = String::new();
    files::regular(file)?
        .take(MAX + 1)
        .read_to_string(&mut data)?;
    if data.len() as u64 > MAX {
        return Err("Retention receipt too large.".into());
    }
    let (signature, statement) = data
        .split_once('\n')
        .ok_or("Missing retention signature.")?;
    access::verify_retention(grants, statement.as_bytes(), &hex::decode(signature)?)?;
    let mut fields = statement.split('\n');
    if fields.next() != Some("Orbit/retention/v1") {
        return Err("Unknown retention receipt.".into());
    }
    let cursor = fields
        .next()
        .ok_or("Missing retention cursor.")?
        .parse::<i64>()?;
    let digest = fields.next().ok_or("Missing retention checkpoint.")?;
    let manifest = fields.next().ok_or("Missing snapshot manifest.")?;
    let base = fields.next().ok_or("Missing enrollment seed.")?;
    let required: Vec<_> = std::iter::once(base).chain(fields).collect();
    for id in std::iter::once(manifest).chain(required.iter().copied()) {
        if id.len() != 64 || !valid_hex(id) || !objects.join(id).is_file() {
            return Err("Incomplete snapshot inventory. Keep the original relay.".into());
        }
    }
    Log::archive_prefix(copy, objects, cursor, digest, manifest, &required)?;
    println!("Archived collection through verified snapshot at {cursor}");
    Ok(())
}
