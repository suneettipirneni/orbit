//! A client may reference a live container concurrently with other writers.
//! Replacing it requires observing every previously accepted admission.
//! Only keyed resource IDs and operation IDs cross this boundary.
//!
//! Two versions prevent a deletion from stranding a concurrent addition.
//!
//! ```text
//! life      L ------------------------------ unchanged by admissions
//! contents  H -- admit A --> hash(H,A) -- admit B --> hash(hash(H,A),B)
//! ```
//!
//! Both additions can cite L. A deletion based on H must now fail. Chaining
//! the contents token also detects a peer's A when the deleting device has
//! seen its own B and would otherwise mistake B for the entire history.
//! Return proposed advances to the caller so a failed ordinary row claim
//! cannot leave any of these guards advanced.

use super::{header::START, storage_error, SEED};
use http::StatusCode;
use rusqlite::{params, Connection, OptionalExtension};
use sha2::{Digest, Sha256};

use crate::policy::{Guards, Policy};

const WIDTH: usize = 2 + 32 + 24;

// A large import can fragment inside the header. The first packet only
// needs to contain the two counts. Validate entries once fully assembled.
pub(super) fn end(policy: Policy, body: &str) -> Result<usize, StatusCode> {
    if !matches!(policy, Policy::Guarded(_)) {
        return Ok(START);
    }
    let count = body
        .get(START..START + 8)
        .and_then(|n| usize::from_str_radix(n, 16).ok())
        .filter(|n| *n > 0 || matches!(policy, Policy::Guarded(Guards::Optional)))
        .ok_or(StatusCode::BAD_REQUEST)?;
    Ok(START + 8 + count * WIDTH)
}

pub(super) struct Advance<'a> {
    resource: &'a str,
    life: Option<String>,
    contents: String,
}

pub(super) fn check<'a>(
    db: &Connection,
    id: &str,
    policy: Policy,
    prefix: &'a str,
) -> Result<Option<Vec<Advance<'a>>>, StatusCode> {
    let mut updates = Vec::new();
    if !matches!(policy, Policy::Guarded(_)) {
        return Ok(Some(updates));
    }
    let mut get = db
        .prepare_cached("SELECT op FROM versions WHERE resource=?1")
        .map_err(storage_error)?;
    let mut version = |key: String| -> Result<String, StatusCode> {
        Ok(get
            .query_row([key], |r| r.get(0))
            .optional()
            .map_err(storage_error)?
            .unwrap_or_else(|| SEED.to_owned()))
    };
    let mut previous = "";
    let mut stale = false;
    for start in (START + 8..prefix.len()).step_by(WIDTH) {
        let kind = &prefix[start..start + 2];
        let resource = &prefix[start + 2..start + 34];
        let expected = &prefix[start + 34..start + WIDTH];
        if resource <= previous {
            return Err(StatusCode::BAD_REQUEST);
        }
        previous = resource;
        let life = version(format!("g:{resource}"))?;
        let contents = version(format!("m:{resource}"))?;
        let removed = life.starts_with('-');
        let next = match kind {
            "00" => {
                stale |= removed || life != expected;
                None
            }
            "01" => {
                stale |= (!removed && life != SEED) || contents != expected;
                Some(id.to_owned())
            }
            // A container can change in place. It has to account for
            // every earlier edit, and replaces the generation in a single
            // decision. The membership-only format has no such operation.
            "03" if matches!(policy, Policy::Guarded(Guards::Replace | Guards::Optional)) => {
                stale |= removed || contents != expected;
                Some(id.to_owned())
            }
            "02" => {
                stale |= removed || contents != expected;
                Some(format!("-{id}"))
            }
            _ => return Err(StatusCode::BAD_REQUEST),
        };
        // A later local admission must not mask an unseen remote one.
        // Chain all accepted operations, including create and remove.
        let digest = Sha256::digest([contents.as_bytes(), id.as_bytes()].concat());
        updates.push(Advance {
            resource,
            life: next,
            contents: hex::encode(&digest[..12]),
        });
    }
    Ok((!stale).then_some(updates))
}

impl Advance<'_> {
    pub(super) fn commit(self, put: &mut rusqlite::Statement<'_>) -> Result<(), StatusCode> {
        if let Some(life) = self.life {
            put.execute(params![format!("g:{}", self.resource), life])
                .map_err(storage_error)?;
        }
        put.execute(params![format!("m:{}", self.resource), self.contents])
            .map_err(storage_error)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::authority::{decide, fixtures::*, header::header_size, install};

    #[test]
    fn a_second_creator_cannot_replace_a_live_generation() {
        let db = Connection::open_in_memory().unwrap();
        install(&db).unwrap();
        let key = "a".repeat(32);
        let create = format!("{MARKER}000000000000000101{key}{SEED}");
        let first = "1".repeat(24);
        assert_eq!(decide(&db, &first, &create), Ok("accepted"));
        assert_eq!(decide(&db, &"2".repeat(24), &create), Ok("conflict"));
        // A later member still cites the original creator.
        let join = format!("{MARKER}000000000000000100{key}{first}");
        assert_eq!(decide(&db, &"3".repeat(24), &join), Ok("accepted"));
    }

    #[test]
    fn invalid_container_sections_are_rejected_before_storing_versions() {
        let db = Connection::open_in_memory().unwrap();
        install(&db).unwrap();
        let id = "1".repeat(24);
        let key = "a".repeat(32);
        let entry = format!("00{key}{SEED}");
        let prefix = format!("{MARKER}00000000");
        // Headers can span fragments. Both counts must be present in
        // the first range and fit inside the declared logical operation.
        assert!(header_size(&prefix, 500).is_err());
        assert!(header_size(&format!("{prefix}00000000"), 500).is_err());
        assert!(header_size(&format!("{prefix}ffffffff"), 500).is_err());
        let header = format!("{prefix}00000002{entry}{entry}");
        assert_eq!(
            header_size(&header[..START + 8], header.len() + 32),
            Ok(header.len())
        );
        assert_eq!(decide(&db, &id, &header), Err(StatusCode::BAD_REQUEST));
        let unknown = format!("{prefix}00000001ff{key}{SEED}");
        assert_eq!(decide(&db, &id, &unknown), Err(StatusCode::BAD_REQUEST));
        assert!(!db
            .prepare("SELECT 1 FROM versions")
            .unwrap()
            .exists([])
            .unwrap());
    }

    #[test]
    fn only_the_new_format_can_replace_a_layout_and_stale_edits_cannot_advance_it() {
        let db = Connection::open_in_memory().unwrap();
        install(&db).unwrap();
        let key = "f".repeat(32);
        let swap = "1".repeat(24);
        let guard = format!("000000000000000103{key}{SEED}");
        assert_eq!(
            decide(&db, &swap, &format!("{MARKER}{guard}")),
            Err(StatusCode::BAD_REQUEST)
        );
        assert_eq!(
            decide(&db, &swap, &format!("{LAYOUT}{guard}")),
            Ok("accepted")
        );
        let edit = format!("{LAYOUT}000000000000000100{key}");
        let stale = "2".repeat(24);
        assert_eq!(
            decide(&db, &stale, &format!("{edit}{SEED}")),
            Ok("conflict")
        );
        // The rejected operation cannot become part of the digest. The
        // next replacement must succeed using only the first swap.
        let digest = Sha256::digest(format!("{SEED}{swap}").as_bytes());
        let expected = hex::encode(&digest[..12]);
        let next = format!("{LAYOUT}000000000000000103{key}{expected}");
        assert_eq!(decide(&db, &"3".repeat(24), &next), Ok("accepted"));
    }

    #[test]
    fn a_conflict_on_an_ordinary_key_does_not_advance_the_membership_chain() {
        let db = Connection::open_in_memory().unwrap();
        install(&db).unwrap();
        let target = "a".repeat(32);
        let key = "b".repeat(32);
        let stale = "1".repeat(24);
        let header = format!("{MARKER}000000010000000100{target}{SEED}{key}{stale}");
        assert_eq!(decide(&db, &"2".repeat(24), &header), Ok("conflict"));
        let remove = format!("{MARKER}000000000000000102{target}{SEED}");
        assert_eq!(decide(&db, &"3".repeat(24), &remove), Ok("accepted"));
        let late = format!("{MARKER}000000010000000100{target}{SEED}{key}{SEED}");
        assert_eq!(decide(&db, &"4".repeat(24), &late), Ok("conflict"));
        assert!(!db
            .prepare("SELECT 1 FROM versions WHERE resource=?1")
            .unwrap()
            .exists([key])
            .unwrap());
    }
}
