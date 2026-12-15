//! A relay backup is a point in the server's history. It cannot include
//! grades that still exist only on a phone. Keep those profiles intact.
//!
//!    running server --> backup directory --> fresh relay directory
//!    access.sqlite      grants.sqlite        grants.sqlite (private)
//!                       checksum last        reset access
//!                                            rename to access.sqlite last
//!
//! The checksum marks a complete backup. The access filename marks a
//! usable restore. A crash before either final step leaves an incomplete
//! copy that the next stage refuses to use. Never merge two histories.

mod databases;
mod files;
mod retention;

use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{Read, Write},
    path::Path,
};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
const SEAL: &str = "orbit-backup-v1.sha256";

// Each database contributes 32 bytes in a fixed order, followed by the
// sorted 64-byte object IDs. This also detects a missing object or mixing
// a database from another backup. An unkeyed checksum detects accidents.
// A party able to replace the whole directory can replace the seal too.
fn fingerprint(root: &Path, destination: Option<&Path>) -> Result<String> {
    let mut hash = Sha256::new();
    hash.update(b"orbit-backup-v1");
    for name in databases::ARCHIVE {
        let path = destination.map(|dir| dir.join(name));
        hash.update(files::database_digest(&root.join(name), path.as_deref())?);
    }
    let objects = destination.map(|dir| dir.join("objects"));
    let names = files::objects(&root.join("objects"), objects.as_deref())?;
    println!("{} encrypted seed objects", names.len());
    for id in names {
        hash.update(id);
    }
    Ok(format!("{}\n", hex::encode(hash.finalize())))
}

pub async fn create(source: &Path, archive: &Path) -> Result<()> {
    files::prepare(source, archive)?;
    databases::save(source, archive)?;
    // Small sample collections can have no downloadable pairing seed.
    // The real seed is immutable after enrollment. Copy it after closing
    // the SQLite readers so it never prolongs their WAL retention.
    databases::hydrate(source, archive).await?;
    files::copy_objects(source, &archive.join("objects")).await?;
    databases::check_inventory(archive)?;
    let digest = fingerprint(archive, None)?;
    files::sync_directory(archive)?;
    let mut seal = files::new_file(&archive.join(SEAL))?;
    seal.write_all(digest.as_bytes())?;
    seal.sync_all()?;
    files::sync_directory(archive)?;
    println!("Backup complete. Keep the owner file and pairing secrets separately.");
    Ok(())
}

fn check(archive: &Path, destination: Option<&Path>) -> Result<()> {
    let mut expected = String::new();
    files::regular(&archive.join(SEAL))?
        .take(66)
        .read_to_string(&mut expected)?;
    if expected.len() != 65 || expected != fingerprint(archive, destination)? {
        return Err("Backup incomplete or damaged. Keep the original relay intact.".into());
    }
    Ok(())
}

pub fn verify(archive: &Path) -> Result<()> {
    check(archive, None)?;
    println!("Backup checksum verified.");
    Ok(())
}

pub async fn restore(
    archive: &Path,
    target: &Path,
    pack: bool,
    options: &[std::path::PathBuf],
) -> Result<()> {
    // Parse before creating a directory. Only a packed copy has the
    // storage layout that can move its older bodies to recovery files.
    let (proof, options) = match options {
        [option, file, rest @ ..] if option.as_os_str() == "--retain-from" && pack => {
            (Some(retention::Policy::Archive(file)), rest)
        }
        [option, file, rest @ ..] if option.as_os_str() == "--expire-through" && pack => {
            (Some(retention::Policy::Expire(file)), rest)
        }
        _ => (None, options),
    };
    let (offload, options) = match options {
        [flag, rest @ ..] if pack && flag.as_os_str() == "--offload-media" => (true, rest),
        _ => (false, options),
    };
    let registry = match options {
        [] => None,
        [option, source] if option.as_os_str() == "--revocations-from" => Some(source.as_path()),
        _ => return Err("Expected --revocations-from STOPPED_RELAY_DIRECTORY".into()),
    };
    if let Some(root) = registry {
        files::outside(root, target)?;
    }
    files::prepare(archive, target)?;
    // Hash the copy before SQLite opens any database. Only the three
    // fixed files and checked seed objects travel to this directory.
    check(archive, Some(target))?;
    databases::check_inventory(target)?;
    // The seal must match before either stream changes. A failure in
    // the second conversion still leaves access.sqlite unpublished.
    if pack {
        databases::pack(target, proof)?;
        if offload {
            crate::snapshot::publish(target).await?;
            databases::offload(target).await?;
        }
    }
    let grants = target.join("grants.sqlite");
    databases::restrict_access(&grants, registry)?;
    files::sync_directory(target)?;
    fs::rename(grants, target.join("access.sqlite"))?;
    files::sync_directory(target)?;
    println!("Restore complete. Start privately and resume only confirmed devices. Old invitations are disabled.");
    Ok(())
}
