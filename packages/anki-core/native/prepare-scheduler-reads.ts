// Anki sometimes updates storage while answering a read. A paired
// connection observes those writes even when no savepoint is open.
//
//   read --> materialize default --> trigger records a row
//                                           |
//   unrelated edit --> commit --> journal sees both writes
//
// Compute implicit defaults in memory. Keep real schedule changes
// such as unburying inside their own journaled transaction. Anki's
// normal behavior stays available on an independent local profile.
import { readFileSync } from "node:fs";

export function prepareSchedulerReads(
  patch: (file: string, anchor: string, replacement: string) => void,
) {
  // An absent rollover hour already means 4 AM. In particular, opening
  // preset settings after a remote import must not leave an uncommitted
  // preference in orbit_touched. An explicit choice still uses Anki's
  // ordinary settings transaction, including a reset to 4 AM.
  patch(
    "scheduler/mod.rs",
    "                        self.set_v2_rollover(4)?;",
    `                        if self.state.orbit_capture.is_none() {
                            self.set_v2_rollover(4)?;
                        }`,
  );
  // CardStats lazily caches a timestamp outside Anki's transaction. On
  // a replica the next unrelated save would claim that card's schedule.
  // Keep computing the same value, but leave the row for an actual grade.
  patch(
    "stats/card.rs",
    "            self.storage.update_card(&new_card)?;",
    `            if self.state.orbit_capture.is_none() {
                self.storage.update_card(&new_card)?;
            }`,
  );
  // Automatic unburying is one of the few scheduler writes performed
  // by a read. Keep the original implementation for local collections.
  const rollover = readFileSync(new URL("./patches/rollover.rs", import.meta.url), "utf8");
  const unbury = "    pub(crate) fn unbury_on_day_rollover(&mut self, today: u32) -> Result<()> {";
  patch(
    "scheduler/bury_and_suspend.rs",
    unbury + "\n        self.for_each_card_in_search(StateKind::Buried,",
    unbury + "\n" + rollover + "        self.for_each_card_in_search(StateKind::Buried,",
  );
}
