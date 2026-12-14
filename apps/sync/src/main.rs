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
mod authority;
mod encoding;
mod fragments;
mod http;
mod log;
mod media;
mod protocol;
mod snapshot;

use rusqlite::Connection;
use std::{env, io::Write, path::PathBuf};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let root = PathBuf::from(
        env::args_os()
            .nth(1)
            .ok_or("Usage: orbit-sync DATA_DIRECTORY")?,
    );
    let access = access::Access::open(&root)?;
    let log = log::Log::new(Connection::open(root.join("stream.sqlite"))?)?;
    let media = log::Log::media(Connection::open(root.join("media.sqlite"))?)?;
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
