//! Wire types and bounds shared by the HTTP handler and SQLite log.
use serde::{Deserialize, Serialize};

pub const LIMIT: usize = 64;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Exchange {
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
    pub body: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub verdict: Option<String>,
}
#[derive(Serialize)]
pub struct Page {
    pub head: i64,
    pub changes: Vec<Entry>,
}

pub fn valid_hex(value: &str) -> bool {
    value
        .bytes()
        .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

impl Exchange {
    pub fn valid(&self) -> bool {
        self.cursor >= 0
            && self.packets.len() <= LIMIT
            && self.packets.iter().all(|p| {
                p.id.len() == 24
                    && valid_hex(&p.id)
                    && p.body.len() >= 32
                    && p.body.len() % 2 == 0
                    && valid_hex(&p.body)
            })
    }
}
