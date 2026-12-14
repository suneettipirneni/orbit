//! Wire types and bounds shared by the HTTP handler and SQLite log.
use crate::encoding::Encoding;
use serde::{Deserialize, Serialize};

// Opt in over HTTP so an old server still accepts the exact protocol 2
// request. Never send a larger batch until the server confirms support.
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

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Exchange {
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
pub struct Page {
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
