//! The Anki config table also contains editor history, scripts, device
//! preferences and local scheduler bookkeeping. Only selected values travel.
//!
//! A read can cause Anki to save an implicit default into SQLite. That
//! looks like an insertion to a trigger even though the user chose nothing.
//! Compare the old and new effective values before creating a sync operation.
//! Otherwise opening a screen offline could overwrite a deliberate choice
//! made earlier on another device.

use rusqlite::{Error::InvalidQuery, Result};
use serde_json::Value;

enum Setting {
    Flag(bool),
    Number { default: u64, max: u64 },
}

use Setting::{Flag, Number};

// Match Anki's effective defaults, including keys it lazily materializes on
// the first read or when saving an unrelated preference.
const SETTINGS: &[(&str, Setting)] = &[
    (
        "rollover",
        Number {
            default: 4,
            max: 23,
        },
    ),
    (
        "collapseTime",
        Number {
            default: 1200,
            max: 86400,
        },
    ),
    ("newSpread", Number { default: 0, max: 2 }),
    ("dayLearnFirst", Flag(false)),
    ("loadBalancerEnabled", Flag(true)),
    ("fsrsShortTermWithStepsEnabled", Flag(false)),
    ("fsrs", Flag(false)),
    ("newCardsIgnoreReviewLimit", Flag(false)),
    ("applyAllParentLimits", Flag(false)),
];

pub(super) fn trigger_condition(alias: &str) -> String {
    let names = SETTINGS
        .iter()
        .map(|(name, _)| *name)
        .chain(super::library::MAPS.iter().copied())
        .map(|name| format!("'{name}'"))
        .collect::<Vec<_>>()
        .join(",");
    format!(" AND {alias}.key COLLATE BINARY IN ({names})")
}

impl Setting {
    fn effective(&self, row: &Value) -> Result<Value> {
        if row.is_null() {
            return Ok(match self {
                Flag(default) => Value::Bool(*default),
                Number { default, .. } => Value::from(*default),
            });
        }
        let hex = row[3].as_str().ok_or(InvalidQuery)?;
        if hex.len() > 32
            || row[1]
                .as_i64()
                .and_then(|n| i32::try_from(n).ok())
                .is_none()
            || !row[2].is_i64()
        {
            return Err(InvalidQuery);
        }
        let bytes = hex::decode(hex).map_err(|_| InvalidQuery)?;
        let value: Value = serde_json::from_slice(&bytes).map_err(|_| InvalidQuery)?;
        match self {
            Flag(_) if value.is_boolean() => Ok(value),
            Number { max, .. } if value.as_u64().is_some_and(|v| v <= *max) => Ok(value),
            _ => Err(InvalidQuery),
        }
    }
}

// Apply the same allowlist and type checks to decrypted rows as to local
// saves. A shared collection key never grants arbitrary config writes.
pub(super) fn changed(key: &Value, before: &Value, after: &Value) -> Result<bool> {
    let name = key[0].as_str().ok_or(InvalidQuery)?;
    let (_, setting) = SETTINGS
        .iter()
        .find(|(k, _)| *k == name)
        .ok_or(InvalidQuery)?;
    Ok(setting.effective(before)? != setting.effective(after)?)
}
