//! Only the host boundary changes on Workers. Rust still decodes packets,
//! validates headers, and decides which opaque versions can advance.
//! The callbacks are synchronous because the Durable Object transaction
//! must finish before any unrelated request can observe its writes.

use crate::policies::COLLECTION;
use js_sys::Function;
use sync_engine::{
    authority, encoding, fragments,
    protocol::{valid_hex, Exchange, Window},
};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn decode(body: &str, delta: bool) -> Result<String, u16> {
    let mut request: Exchange = serde_json::from_str(body).map_err(|_| 400u16)?;
    encoding::unpack(&mut request, 8 * 1024 * 1024).map_err(|e| e.as_u16())?;
    if !request.valid(if delta {
        Window::Delta
    } else {
        Window::Standard
    }) {
        return Err(400);
    }
    serde_json::to_string(&request).map_err(|_| 500)
}

#[wasm_bindgen]
pub fn fragment(id: &str, body: &str, protocol: u8) -> Result<Option<String>, u16> {
    if !valid_hex(body) {
        return Err(400);
    }
    let Some(piece) = fragments::parse(id, body).map_err(|e| e.as_u16())? else {
        return Ok(None);
    };
    let header = if piece.part == 0 {
        Some(
            authority::upload_header(COLLECTION, piece.range, piece.total, protocol)
                .map_err(|e| e.as_u16())?,
        )
    } else {
        None
    };
    Ok(Some(
        serde_json::json!({
            "id":piece.id, "part":piece.part, "total":piece.total,
            "offset":piece.part * fragments::SIZE, "range":piece.range, "header":header
        })
        .to_string(),
    ))
}

#[wasm_bindgen]
pub fn decide(
    id: &str,
    body: &str,
    protocol: u8,
    total: usize,
    get: &Function,
    set: &Function,
) -> Result<String, u16> {
    if !valid_hex(body) || total > 1_000_000_000 {
        return Err(400);
    }
    let size =
        authority::upload_header(COLLECTION, body, total, protocol).map_err(|e| e.as_u16())?;
    let header = body.get(..size).ok_or(400u16)?;
    let verdict = authority::decide_versions(
        COLLECTION,
        protocol,
        id,
        header,
        |key| {
            get.call1(&JsValue::NULL, &key.into())
                .map(|v| v.as_string())
                .map_err(|_| http::StatusCode::SERVICE_UNAVAILABLE)
        },
        |key, value| {
            set.call2(&JsValue::NULL, &key.into(), &value.into())
                .map(|_| ())
                .map_err(|_| http::StatusCode::SERVICE_UNAVAILABLE)
        },
    )
    .map_err(|e| e.as_u16())?;
    Ok(verdict.to_owned())
}

#[wasm_bindgen]
pub fn current_protocol() -> u8 {
    sync_engine::protocol::CURRENT
}

#[wasm_bindgen]
pub fn checkpoint(previous: &str, wire: &str, logical: &str) -> Result<String, u16> {
    let bytes = hex::decode(previous).map_err(|_| 500u16)?;
    let logical = (wire != logical).then_some(logical);
    Ok(hex::encode(sync_engine::protocol::next_checkpoint(
        &bytes, wire, logical,
    )))
}
