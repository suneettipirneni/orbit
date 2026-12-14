//! Local scheduling information never crosses the wire. A keyed label lets
//! the relay find a completed transfer without knowing the filename or hash.
//!
//! A deck import might contain thousands of pictures, but the current
//! card only needs one of them. Derive a stable label from the filename
//! using a private key. The server can match that label to earlier uploads
//! without receiving the review text. Matching tells us which bytes to try
//! first. The client must still authenticate the returned file.

use super::{capture, crypto, state::Store, valid_name, Result};
use ring::hmac;
use serde_json::Value;

pub fn references(texts: &[String]) -> Vec<String> {
    let mut names = Vec::new();
    for text in texts {
        anki::text::replace_media_refs(text, |name| {
            if names.len() < 8 && valid_name(name) && !names.iter().any(|s| s == name) {
                names.push(name.to_owned());
            }
            None
        });
        if names.len() == 8 {
            break;
        }
    }
    names
}

fn label(key: &hmac::Key, name: &str) -> String {
    hex::encode(&hmac::sign(key, name.as_bytes()).as_ref()[..16])
}

pub fn plan(store: &Store, secret: &str, review: Vec<String>, defer_scan: bool) -> Result<Value> {
    let derived = hmac::sign(
        &hmac::Key::new(hmac::HMAC_SHA256, &hex::decode(secret)?),
        b"Orbit/media/lookup/v1",
    );
    let key = hmac::Key::new(hmac::HMAC_SHA256, derived.as_ref());
    let mut want = String::new();
    let mut priority = None;
    let names = references(&review);
    for name in &names {
        // Do not let a newer working copy overtake an older saved version.
        if defer_scan {
            if store.has_pending(name)? {
                priority = Some(name.as_str());
                break;
            }
            continue;
        }
        // Stage a new review asset before walking an import. Never follow a
        // symlink, including one introduced after the scheduler issued a turn.
        match store.media.join(name).symlink_metadata() {
            Ok(meta) if meta.is_file() && priority.is_none() => {
                capture::record(store, name)?;
                if store.has_pending(name)? {
                    priority = Some(name.as_str());
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound && !store.has_pending(name)? => {
                want.push_str(&label(&key, name));
            }
            _ => {}
        }
    }
    let scanning = defer_scan || priority.is_some() || capture::scan(store, true)?;
    let mut page = store.pending(priority)?;
    let mut index = String::new();
    // Derive hints from the original sealed bytes, even for a journal
    // created before this extension was installed or after a lost reply.
    for packet in page["packets"].as_array().ok_or("Invalid media page.")? {
        let (header, data) = crypto::open(&store.key, &serde_json::from_value(packet.clone())?)?;
        index.push_str(&label(&key, &header.name));
        index.push_str(&header.transfer);
        index.push(if header.offset + data.len() as u64 == header.size {
            '1'
        } else {
            '0'
        });
    }
    page["index"] = index.into();
    page["want"] = want.into();
    if let Some(id) = super::seed::next(store, &names)? {
        page["seed"] = id.into()
    }
    // A repair can take several requests even at the head of the log.
    // Keep the worker awake until it can resume its usual forward read.
    let repairing = super::repair::plan(store, &mut page)?;
    page["scanning"] = (scanning || repairing).into();
    Ok(page)
}
