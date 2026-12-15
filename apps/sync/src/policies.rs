//! Orbit's encrypted protocol exposes a marker and opaque versions.
//! Only a device can see which cards or notes they describe. The relay
//! chooses the permitted decision from this fixed registry, and the
//! receiving device re-derives the marker from the decrypted rows.
//!
//! Existing markers are durable data. Add a new marker for a different
//! behavior so an offline device's queued edits keep their original rules.

use sync_engine::policy::{Guards, Policy, Rule, Rules};

pub const COLLECTION: Rules = &[
    // v1 conditional edits (including grades) and single assignments.
    Rule::new("4f726269742f7772697465732f763100", 2, Policy::Conditional).named("MAGIC"),
    Rule::new("4f726269742f7772697465732f763101", 2, Policy::Assign).named("ASSIGN"),
    // Tag removal depends on what the editor observed. Additions commute.
    Rule::new(
        "4f726269742f7772697465732f763200",
        2,
        Policy::RequireParents,
    )
    .named("DELTA"),
    Rule::new("4f726269742f7772697465732f763201", 2, Policy::Additive).named("ADD"),
    // Existing v2 clients could submit the original container format.
    Rule::new(
        "4f726269742f7772697465732f763300",
        2,
        Policy::Guarded(Guards::Membership),
    )
    .named("GUARDED"),
    // Both devices may unbury at midnight without consuming a grade.
    Rule::new("4f726269742f7772697465732f763400", 4, Policy::CheckOnly).named("RESTORE_QUEUE"),
    // Field layouts support replacement. A preset can change without
    // changing the membership of a single deck.
    Rule::new(
        "4f726269742f7772697465732f763500",
        5,
        Policy::Guarded(Guards::Replace),
    )
    .named("LAYOUT"),
    Rule::new(
        "4f726269742f7772697465732f763600",
        6,
        Policy::Guarded(Guards::Optional),
    )
    .named("PRESETS"),
];

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;
    use sync_engine::{
        log::Log,
        protocol::{Exchange, Packet, Window},
    };

    // Exercise the public API as an ordinary consumer. In particular,
    // a check-only wake must not advance the version a grade consumes.
    #[test]
    fn orbit_markers_select_the_intended_policy() {
        let log = Log::new(Connection::open_in_memory().unwrap(), COLLECTION).unwrap();
        let mut packets = vec![];
        for (i, (version, flag)) in [(4, 0), (1, 0), (1, 0), (1, 1)].into_iter().enumerate() {
            let prefix = hex::encode(format!("Orbit/writes/v{version}"));
            packets.push(Packet {
                id: format!("{:024x}", i + 1),
                body: format!("{prefix}{flag:02x}00000001{:032x}{:024x}{:032x}", 1, 0, i),
            });
        }
        let page = log
            .exchange(
                Exchange {
                    protocol: Some(6),
                    cursor: 0,
                    checkpoint: None,
                    receipt: None,
                    encoding: None,
                    packets,
                    wait: false,
                },
                Window::Standard,
                Default::default(),
            )
            .unwrap();
        let decisions: Vec<_> = page
            .changes
            .iter()
            .map(|row| row.verdict.as_deref().unwrap())
            .collect();
        assert_eq!(decisions, ["accepted", "accepted", "conflict", "rebased"]);
    }
}
