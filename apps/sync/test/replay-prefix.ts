import assert from "node:assert/strict";
import { copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { openCollection } from "@orbit/anki-core";
import { replica } from "../../../packages/collection/src/native/orbit-sync.ts";
import { assertConverged, hashes } from "./convergence.ts";
import type { devices } from "./three-devices.ts";

type Group = Awaited<ReturnType<typeof devices>>;
type Entries = Parameters<Group["a"]["applyGroup"]>[0];

// A later edit can cover up a bad earlier one. For example, all readers
// might agree on a final deck title despite losing the first rename. Test
// the state after *every* entry, while each intermediate title is visible.
//
//   reader 1:  seed -> A ------> B ------> C
//                      ^         ^         ^
//   reader 2:  seed -> A         |         |
//              seed -> group(A,B)          |
//              seed -> group(A,B,C) -------+
//
// The second path starts from a fresh copy each time, then closes and
// reopens before comparing. The two readers replay actual authenticated
// relay entries offline. They never submit or enroll as new devices.
export function replayFrom(peer: Group["a"], config: Group["mediaConfig"]["Mac"]) {
  const start = peer.status().cursor;
  const location = (suffix: string) =>
    join(dirname(peer.db.databasePath), "round-" + start + "-" + suffix + ".anki2");
  // Copy a consistent committed snapshot including writes still in the
  // SQLite log. This scenario removes each sound before the next round.
  const seed = location("seed");
  peer.db.query("VACUUM INTO ?", [seed]);
  function open(name: string) {
    const path = location(name);
    copyFileSync(seed, path);
    return openCollection(path);
  }
  return async (entries: Entries) => {
    assert.equal(entries.length, 9);
    using live = open("single");
    const single = replica(live, config);
    for (const [index, row] of entries.entries()) {
      assert.equal(row.cursor, start + index + 1);
      single.apply(row.cursor, row);
      const path = location(String(row.cursor));
      {
        using writer = open(String(row.cursor));
        const grouped = replica(writer, config);
        // The native batching budget is cooperative. A large entry
        // may require a single apply before batching can resume.
        let applied = 0;
        while (applied <= index) {
          const result = await grouped.applyGroup(entries.slice(applied, index + 1));
          if (result.applied === 0) {
            const entry = entries[applied++];
            grouped.apply(entry.cursor, entry);
          } else applied += result.applied;
        }
      }
      using db = openCollection(path);
      assertConverged(
        [
          { db: live, ...single },
          { db, ...replica(db, config) },
        ],
        row.cursor,
      );
    }
    return hashes(live);
  };
}
