//! Base64 is a transport option. Keep the journal, fragments, version
//! proofs and duplicate detection byte-identical across client upgrades.
//!
//! A retry may be hex even when the original upload used Base64. Comparing
//! the wire strings would turn a safe retry into an ID collision. Apply
//! the byte budget to the expanded form too, before opening a transaction.

use crate::protocol::{Exchange, Page, Payload};
use base64::{engine::general_purpose::STANDARD, Engine};
use http::StatusCode;
use serde::{Deserialize, Serialize};

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Encoding {
    Base64,
}

// The request body identifies its own encoding. Dropping an HTTP header
// may disable a smaller response but cannot reinterpret an upload.
pub fn unpack(input: &mut Exchange, mut budget: usize) -> Result<(), StatusCode> {
    let Some(Encoding::Base64) = input.encoding.take() else {
        return Ok(());
    };
    for packet in &mut input.packets {
        let bytes = STANDARD
            .decode(&packet.body)
            .map_err(|_| StatusCode::BAD_REQUEST)?;
        budget = budget
            .checked_sub(bytes.len() * 2)
            .ok_or(StatusCode::PAYLOAD_TOO_LARGE)?;
        packet.body = hex::encode(bytes);
    }
    Ok(())
}

pub fn pack(page: &mut Page) -> Result<(), StatusCode> {
    for entry in page.changes.iter_mut().chain(&mut page.preview) {
        if let Payload::Body(body) = &mut entry.payload {
            let bytes = hex::decode(&*body).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
            *body = STANDARD.encode(bytes);
        }
    }
    page.encoding = Some(Encoding::Base64);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::protocol::Packet;

    #[test]
    fn reject_oversized_expansions_and_noncanonical_input() {
        let unpack_body = |body: &str, budget| {
            let mut request = Exchange {
                checkpoint: None,
                receipt: None,
                encoding: Some(Encoding::Base64),
                protocol: Some(2),
                cursor: 0,
                wait: false,
                packets: vec![Packet {
                    id: "0".repeat(24),
                    body: body.to_string(),
                }],
            };
            unpack(&mut request, budget)?;
            Ok(request.packets.remove(0).body)
        };
        assert_eq!(
            unpack_body("AAECAwQFBgcICQoLDA3+/w==", 32).unwrap(),
            "000102030405060708090a0b0c0dfeff"
        );
        assert_eq!(unpack_body("AA==", 1), Err(StatusCode::PAYLOAD_TOO_LARGE));
        for bad in ["AA", "AA==\n", "AB==", "_w=="] {
            assert_eq!(unpack_body(bad, 32), Err(StatusCode::BAD_REQUEST));
        }
    }
}
