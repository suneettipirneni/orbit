//! One private, append-only encrypted collection per data directory.
mod authority;
mod fragments;
mod http;
mod log;
mod media;
mod protocol;
mod snapshot;

use protocol::valid_hex;
use rusqlite::Connection;
use std::{env, fs, io::Write, path::PathBuf};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let root = PathBuf::from(
        env::args_os()
            .nth(1)
            .ok_or("Usage: orbit-sync DATA_DIRECTORY")?,
    );
    let token = fs::read_to_string(root.join("token"))?;
    let token = token.trim();
    if token.len() != 64 || !valid_hex(token) {
        return Err("Invalid token file. Supply 32 random bytes as lowercase hex.".into());
    }
    let log = log::Log::new(Connection::open(root.join("stream.sqlite"))?)?;
    let media = log::Log::media(Connection::open(root.join("media.sqlite"))?)?;
    let router = http::router(log, media, token, root.join("objects"));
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
