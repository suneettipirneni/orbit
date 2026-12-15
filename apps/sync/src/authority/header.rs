//! Decode the public prefix before assigning a position in the log.
//! Each byte is two ASCII hex characters. Lengths here count characters.
//!
//! ```text
//! marker  count  optional guards  claim 0 ... claim N  ciphertext + tag
//!   32      8                           | key 32 | parent 24 |
//! ```
//!
//! A large import may send the rest of its claims in later fragments.
//! Calculate the expected end from the first fragment and the declared
//! full size. Only decide() reads the assembled keys and their parents.
//! Keep these widths in step with the native sync/versions/header.rs.

use super::containers;
use axum::http::StatusCode;

pub(super) const MAGIC: &str = "4f726269742f7772697465732f763100";
pub(super) const ASSIGN: &str = "4f726269742f7772697465732f763101";
// Version two addresses individual note memberships. Only additive
// transactions can advance multiple stale heads together.
pub(super) const DELTA: &str = "4f726269742f7772697465732f763200";
pub(super) const ADD: &str = "4f726269742f7772697465732f763201";
pub(super) const RESTORE_QUEUE: &str = "4f726269742f7772697465732f763400";
pub(super) const START: usize = MAGIC.len() + 8;
pub(super) const WIDTH: usize = 32 + 24;

// Lowercase hex and packet length were validated by the HTTP boundary.
// Reject unversioned writes. Pre-upgrade log entries remain readable.
// Check the prefix before recording even the first fragment. Otherwise
// an old sender could introduce an unreadable entry without raising the
// collection's minimum reader version.
pub fn upload_header(body: &str, total: usize, protocol: u8) -> Result<usize, StatusCode> {
    if (protocol < 4 && body.starts_with(RESTORE_QUEUE))
        || (protocol < 5 && body.starts_with(containers::LAYOUT))
        || (protocol < 6 && body.starts_with(containers::PRESETS))
    {
        return Err(StatusCode::UPGRADE_REQUIRED);
    }
    header_size(body, total)
}

pub(super) fn header_size(body: &str, total: usize) -> Result<usize, StatusCode> {
    let delta = body.starts_with(DELTA) || body.starts_with(ADD);
    if (!body.starts_with(MAGIC)
        && !body.starts_with(ASSIGN)
        && !body.starts_with(RESTORE_QUEUE)
        && !delta
        && !containers::guarded(body))
        || body.len() < START
    {
        return Err(StatusCode::BAD_REQUEST);
    }
    let count = usize::from_str_radix(&body[MAGIC.len()..START], 16)
        .map_err(|_| StatusCode::BAD_REQUEST)?;
    let start = containers::end(body)?;
    if total < start + 32
        || count > (total - start - 32) / WIDTH
        || ((body.starts_with(ASSIGN) || body.starts_with(RESTORE_QUEUE)) && count != 1)
        || ((delta || body.starts_with(containers::PRESETS)) && count == 0)
    {
        return Err(StatusCode::BAD_REQUEST);
    }
    Ok(start + count * WIDTH)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_first_fragment_already_requires_a_compatible_writer() {
        let prefix = format!("{RESTORE_QUEUE}00000001");
        assert_eq!(
            upload_header(&prefix, 500_000, 3),
            Err(StatusCode::UPGRADE_REQUIRED)
        );
        assert_eq!(upload_header(&prefix, 500_000, 4), Ok(START + WIDTH));
        let layout = format!("{}0000000100000001", containers::LAYOUT);
        assert_eq!(
            upload_header(&layout, 500_000, 4),
            Err(StatusCode::UPGRADE_REQUIRED)
        );
        assert_eq!(
            upload_header(&layout, 500_000, 5),
            Ok(START + 8 + 58 + WIDTH)
        );
    }

    #[test]
    fn preset_edits_require_v6_and_a_claim_even_when_no_deck_moves() {
        let edit = format!("{}0000000100000000", containers::PRESETS);
        assert_eq!(
            upload_header(&edit, 500_000, 5),
            Err(StatusCode::UPGRADE_REQUIRED)
        );
        assert_eq!(upload_header(&edit, 500_000, 6), Ok(START + 8 + WIDTH));
        let empty = format!("{}0000000000000000", containers::PRESETS);
        assert_eq!(
            upload_header(&empty, 500_000, 6),
            Err(StatusCode::BAD_REQUEST)
        );
        let absent = format!("{}0000000100000000", containers::LAYOUT);
        assert_eq!(
            upload_header(&absent, 500_000, 6),
            Err(StatusCode::BAD_REQUEST)
        );
    }

    #[test]
    fn only_additive_or_conditional_headers_can_have_multiple_claims() {
        for (marker, count, valid) in [
            (RESTORE_QUEUE, 0, false),
            (RESTORE_QUEUE, 2, false),
            (RESTORE_QUEUE, 1, true),
            (ASSIGN, 2, false),
            (ADD, 0, false),
            (DELTA, 0, false),
            (ADD, 2, true),
            (DELTA, 2, true),
        ] {
            let prefix = format!("{marker}{count:08x}");
            let size = START + count * WIDTH;
            assert_eq!(header_size(&prefix, size + 32).is_ok(), valid);
        }
    }
}
