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
use http::StatusCode;

use crate::policy::{resolve, Guards, Policy, Rules};

pub(super) const START: usize = 32 + 8;
pub(super) const WIDTH: usize = 32 + 24;

// Only the prefix may have arrived. Check the declared size against the
// complete operation before reserving space for a fragmented header.
pub fn upload_header(
    rules: Rules,
    body: &str,
    total: usize,
    protocol: u8,
) -> Result<usize, StatusCode> {
    let policy = resolve(rules, body, protocol)?;
    let count = body
        .get(32..START)
        .and_then(|n| usize::from_str_radix(n, 16).ok())
        .ok_or(StatusCode::BAD_REQUEST)?;
    let start = containers::end(policy, body)?;
    let valid = match policy {
        Policy::Assign | Policy::CheckOnly => count == 1,
        Policy::Additive | Policy::RequireParents | Policy::Guarded(Guards::Optional) => count > 0,
        Policy::Conditional | Policy::Guarded(_) => true,
    };
    if !valid || start > total.saturating_sub(32) || count > (total - start - 32) / WIDTH {
        return Err(StatusCode::BAD_REQUEST);
    }
    Ok(start + count * WIDTH)
}

#[cfg(test)]
pub(super) fn header_size(body: &str, total: usize) -> Result<usize, StatusCode> {
    upload_header(super::fixtures::RULES, body, total, 6)
}

#[cfg(test)]
mod tests {
    use super::super::fixtures::*;
    use super::*;

    #[test]
    fn the_first_fragment_already_requires_a_compatible_writer() {
        let prefix = format!("{CHECK}00000001");
        assert_eq!(
            upload_header(RULES, &prefix, 500_000, 3),
            Err(StatusCode::UPGRADE_REQUIRED)
        );
        assert_eq!(upload_header(RULES, &prefix, 500_000, 4), Ok(START + WIDTH));
        let layout = format!("{}0000000100000001", LAYOUT);
        assert_eq!(
            upload_header(RULES, &layout, 500_000, 4),
            Err(StatusCode::UPGRADE_REQUIRED)
        );
        assert_eq!(
            upload_header(RULES, &layout, 500_000, 5),
            Ok(START + 8 + 58 + WIDTH)
        );
    }

    #[test]
    fn optional_guards_require_v6_and_a_claim_even_when_no_deck_moves() {
        let edit = format!("{}0000000100000000", OPTIONAL);
        assert_eq!(
            upload_header(RULES, &edit, 500_000, 5),
            Err(StatusCode::UPGRADE_REQUIRED)
        );
        assert_eq!(
            upload_header(RULES, &edit, 500_000, 6),
            Ok(START + 8 + WIDTH)
        );
        let empty = format!("{}0000000000000000", OPTIONAL);
        assert_eq!(
            upload_header(RULES, &empty, 500_000, 6),
            Err(StatusCode::BAD_REQUEST)
        );
        let absent = format!("{}0000000100000000", LAYOUT);
        assert_eq!(
            upload_header(RULES, &absent, 500_000, 6),
            Err(StatusCode::BAD_REQUEST)
        );
    }

    #[test]
    fn only_additive_or_conditional_headers_can_have_multiple_claims() {
        for (marker, count, valid) in [
            (CHECK, 0, false),
            (CHECK, 2, false),
            (CHECK, 1, true),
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
