//! One private, append-only encrypted collection per data directory.
//!
//! One router shares grants across three ways of obtaining data.
//!
//! ```text
//! /v1/changes  -> stream.sqlite   ordered edits and server decisions
//! /v1/media    -> media.sqlite    independent attachment log
//! /v1/objects  -> objects/        immutable pairing snapshot
//! ```
//!
//! A stalled attachment request should never hold the collection log's
//! SQLite mutex. Neither log's cursor has meaning in the other database.

mod access;
mod backup;
mod capacity;
use orbit_sync::schema;
use sync_engine::{encoding, log, media, protocol};
mod http;
mod snapshot;

use std::{env, io::Write, path::PathBuf};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    // Maintenance commands run on the host with direct file access.
    // Keep backups entirely outside the network API and its credentials.
    let args: Vec<_> = env::args_os().skip(1).map(PathBuf::from).collect();
    let root = match args.as_slice() {
        [flag, from, to] if flag.as_os_str() == "--backup" => return backup::create(from, to),
        [flag, from, to, options @ ..] if flag.as_os_str() == "--restore" || flag.as_os_str() == "--restore-packed" => {
            let registry = match options {
                [] => None,
                [option, source] if option.as_os_str() == "--revocations-from" => Some(source.as_path()),
                _ => return Err("Expected --revocations-from STOPPED_RELAY_DIRECTORY".into()),
            };
            return backup::restore(from, to, flag.as_os_str() == "--restore-packed", registry);
        }
        [flag, from] if flag.as_os_str() == "--verify" => return backup::verify(from),
        [root] if !root.as_os_str().to_string_lossy().starts_with("--") => root,
        _ => return Err("Usage: orbit-sync DATA_DIRECTORY | --backup DATA_DIRECTORY NEW_BACKUP | --verify BACKUP | (--restore | --restore-packed) BACKUP NEW_DIRECTORY [--revocations-from STOPPED_RELAY_DIRECTORY]".into()),
    };
    let access = access::Access::open(root)?;
    let log = log::Log::open_schema(root.join("stream.sqlite"), &schema::schema()?)?;
    let media = log::Log::open_media(root.join("media.sqlite"))?;
    capacity::configure(&log, "ORBIT_COLLECTION_MAX_BYTES")?;
    capacity::configure(&media, "ORBIT_MEDIA_MAX_BYTES")?;
    let router = http::router(log, media, access, root.join("objects"));
    let bind = env::var("ORBIT_BIND").unwrap_or_else(|_| "127.0.0.1:4181".into());
    let listener = tokio::net::TcpListener::bind(bind).await?;
    println!("Orbit Sync listening on {}", listener.local_addr()?);
    std::io::stdout().flush()?;
    axum::serve(listener, router)
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await?;
    Ok(())
}
