//! The relay can compare a claim without reading the encrypted edit.
//! A claim pairs an opaque resource ID (what changed) with its parent
//! (the last operation the author saw for that resource).
//!
//! All offsets below count ASCII hex characters, two per byte.
//!
//! ```text
//!   marker | count | optional guards | claim 0 | ... | ciphertext
//!                                         | key | parent |
//!                                         | 32  |   24   |
//! ```
//!
//! Count excludes guards, which have their own count and layout.
//! Keep this format in step with packages/sync-engine/src/authority.rs. Old entries
//! stay in the log, so a new reader must still find their exact boundary.

use rusqlite::{Error::InvalidQuery, Result};

// Hex header: marker, u32 count, then (128-bit opaque resource, 96-bit
// predecessor operation) pairs in lexical order. Zero denotes the seed.
pub(super) const MAGIC: &str = "4f726269742f7772697465732f763100";
pub(super) const ASSIGN: &str = "4f726269742f7772697465732f763101";
// Version two addresses individual note memberships. Only additive
// transactions can advance multiple stale heads together.
pub(super) const DELTA: &str = "4f726269742f7772697465732f763200";
pub(super) const ADD: &str = "4f726269742f7772697465732f763201";
pub(super) const GUARDED: &str = "4f726269742f7772697465732f763300";
// Version 6 keeps the layout guard format. A preset edit that
// changes no memberships can have a nonempty claim list and zero guards.
pub(super) const PRESETS: &str = "4f726269742f7772697465732f763600";
pub(super) const LAYOUT: &str = "4f726269742f7772697465732f763500";
pub(super) const RESTORE_QUEUE: &str = "4f726269742f7772697465732f763400";
const GUARD_WIDTH: usize = 2 + WIDTH;
const START: usize = MAGIC.len() + 8;
const KEY_WIDTH: usize = 32;
const WIDTH: usize = KEY_WIDTH + 24;
pub(super) const SEED: &str = "000000000000000000000000";

// The count reserves eight hex digits even for one claim. A reader
// must find the end of the header before it can decrypt anything.
pub(super) fn prefix(marker: &str, count: usize) -> String {
    format!("{marker}{count:08x}")
}

pub(in crate::sync) fn has_layouts(body: &str) -> bool {
    body.starts_with(LAYOUT) || body.starts_with(PRESETS)
}

pub(super) fn guarded(body: &str) -> bool {
    body.starts_with(GUARDED) || has_layouts(body)
}

pub(in crate::sync) fn tag_delta(body: &str) -> bool {
    body.starts_with(ADD) || body.starts_with(DELTA) || guarded(body)
}

pub(in crate::sync) fn split(body: &str) -> Result<(&str, &str)> {
    if !body.starts_with(MAGIC)
        && !body.starts_with(ASSIGN)
        && !tag_delta(body)
        && !body.starts_with(RESTORE_QUEUE)
    {
        return Ok(("", body));
    }
    let count = usize::from_str_radix(body.get(MAGIC.len()..START).ok_or(InvalidQuery)?, 16)
        .map_err(|_| InvalidQuery)?;
    let end = claims_start(body)? + count * WIDTH;
    if end + 32 > body.len() || !body.is_ascii() {
        return Err(InvalidQuery);
    }
    Ok(body.split_at(end))
}

// A guard sits before the ordinary claims. It adds a one-byte
// operation (enter, create, remove or replace) to a key and a generation or
// membership digest. Both verification and commit read the same slices.
pub(super) struct Guard<'a> {
    pub kind: &'a str,
    pub key: &'a str,
    pub expected: &'a str,
}

fn claims_start(body: &str) -> Result<usize> {
    if !guarded(body) {
        return Ok(START);
    }
    let count = body
        .get(START..START + 8)
        .and_then(|s| usize::from_str_radix(s, 16).ok())
        .filter(|n| *n > 0 || body.starts_with(PRESETS))
        .ok_or(InvalidQuery)?;
    let end = START + 8 + count * GUARD_WIDTH;
    if end > body.len() {
        return Err(InvalidQuery);
    }
    Ok(end)
}

pub(super) fn guards(header: &str) -> Result<impl ExactSizeIterator<Item = Guard<'_>>> {
    let end = claims_start(header)?;
    Ok((START + 8..end).step_by(GUARD_WIDTH).map(|i| {
        let (kind, pair) = header[i..i + GUARD_WIDTH].split_at(2);
        let (key, expected) = pair.split_at(KEY_WIDTH);
        Guard {
            kind,
            key,
            expected,
        }
    }))
}

// Iterate only the clear header returned by split(). That check already
// established ASCII boundaries and an exact multiple of WIDTH. Borrow
// both slices so a large import never allocates a second list of IDs.
pub(super) fn pairs(header: &str) -> Result<impl ExactSizeIterator<Item = (&str, &str)>> {
    let start = claims_start(header)?;
    Ok((start..header.len())
        .step_by(WIDTH)
        .map(|i| header[i..i + WIDTH].split_at(KEY_WIDTH)))
}

// A simple grade has just one authenticated claim, its schedule.
// A transaction with additional claims cannot be linked by guessing
// which predecessor in the sorted header belongs to this card.
pub(in crate::sync) fn single_claim(body: &str) -> Result<Option<(&str, &str)>> {
    let (header, _) = split(body)?;
    if !header.starts_with(MAGIC) || header.len() != START + WIDTH {
        return Ok(None);
    }
    Ok(pairs(header)?.next())
}

// Find the operation replaced by a multi-resource review decision.
// Its schedule claim remains valid evidence after later grades arrive.
pub(in crate::sync) fn predecessor<'a>(body: &'a str, resource: &str) -> Result<Option<&'a str>> {
    let (header, _) = split(body)?;
    if !header.starts_with(MAGIC) {
        return Ok(None);
    }
    Ok(pairs(header)?.find_map(|(key, parent)| (key == resource).then_some(parent)))
}
