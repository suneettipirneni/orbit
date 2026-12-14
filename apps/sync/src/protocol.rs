//! Wire types and bounds shared by the HTTP handler and SQLite log.
//!
//! The protocol selects the collection reader, the window bounds the
//! number of entries, and the byte budget bounds memory even for a single
//! large packet. Media omits the collection protocol. A response head
//! names the log tip even when the returned page stops before it.
//!
//! One message can ask for more rows and submit an edit at the same time.
//! Here's a phone downloading old changes while you continue studying.
//!
//! ```text
//! position          40          56                 90
//!                   |           |                  |
//! request      saved here       |        earlier upload stored here
//!             (cursor and       |           (optional receipt)
//!              checkpoint)      |
//! response             rows 41..56        log already has 90 rows
//!                         end digest           head digest
//! ```
//!
//! A digest is a short fingerprint of the packet IDs up to one position.
//! The two in the reply help the phone start its next requests early.
//! Neither says that the phone finished saving any of the returned rows.

use crate::encoding::Encoding;
use serde::{Deserialize, Serialize};

// Delta windows are independent of the collection protocol. Never send
// a larger batch until the server confirms support.
#[derive(Clone, Copy)]
pub enum Window {
    Standard,
    Delta,
}
impl Window {
    pub fn limit(self) -> usize {
        match self {
            Self::Standard => 64,
            Self::Delta => 256,
        }
    }
}

/// The client relies on more history than it has saved in order. This
/// can be an upload awaiting its echo or a picture shown early on a card.
/// A backup restore must not silently invalidate either promise.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Receipt {
    pub cursor: i64,
    pub checkpoint: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Exchange {
    pub receipt: Option<Receipt>,
    pub checkpoint: Option<String>,
    pub encoding: Option<Encoding>,
    #[serde(default)]
    pub protocol: Option<u8>,
    pub cursor: i64,
    pub packets: Vec<Packet>,
    #[serde(default)]
    pub wait: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Packet {
    pub id: String,
    pub body: String,
}
#[derive(Serialize)]
pub struct Entry {
    pub cursor: i64,
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub body: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub echo: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub verdict: Option<String>,
}
#[derive(Serialize)]
pub struct Checkpoints {
    pub end: String,
    pub head: String,
}
#[derive(Serialize)]
pub struct Page {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub checkpoints: Option<Checkpoints>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub encoding: Option<Encoding>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub preview: Vec<Entry>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub delta: Option<u8>,
    pub head: i64,
    pub changes: Vec<Entry>,
}

pub fn valid_hex(value: &str) -> bool {
    value
        .bytes()
        .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

impl Exchange {
    pub fn valid(&self, window: Window) -> bool {
        self.cursor >= 0
            && self
                .checkpoint
                .as_ref()
                .is_none_or(|value| value.len() == 64 && valid_hex(value))
            && self.receipt.as_ref().is_none_or(|receipt| {
                self.checkpoint.is_some()
                    && receipt.cursor > self.cursor
                    && receipt.checkpoint.len() == 64
                    && valid_hex(&receipt.checkpoint)
            })
            && self.packets.len() <= window.limit()
            && self.packets.iter().all(|p| {
                p.id.len() == 24
                    && valid_hex(&p.id)
                    && p.body.len() >= 32
                    && p.body.len() % 2 == 0
                    && valid_hex(&p.body)
            })
    }
}
