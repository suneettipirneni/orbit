// A conflict decision is a new local command. It refers to a comparison
// that may have changed while the dialog was open. Send only the choice
// and the identity of that comparison, never a reconstructed row from
// the UI. The owner verifies the version and computes any replacement.
//
//   inspect -> show current and retained -> resolve(id, version, choice)
//                                              |           |
//                                      stale: reread    saved: wake sync
//
// All resolutions share a lane because each receipt replaces the counts
// for the whole inbox. Two clicks on one entry share the first decision.

import type { ConflictDecision, ConflictHost, ConflictInbox } from "./types.ts";
import type { SyncClient, SyncState } from "../types.ts";
import { validCounts } from "../profile/progress.ts";
import { publishLocalCounts } from "../session/local-progress.ts";
import type { WritableStore } from "../store.ts";

// The local owner authenticates the version and builds the compensating
// changes. UI code never gets a generic write primitive or the replica key.
export function createInbox(
  host: ConflictHost | undefined,
  submit: SyncClient["mutate"],
  status: WritableStore<SyncState>,
  check: () => void,
): ConflictInbox {
  return {
    async inspect(before = null, scope) {
      check();
      if (!host) return { entries: [], total: 0, next: null };
      return scope === undefined ? host.inspect(before) : host.inspect(before, scope);
    },
    resolve({ id, version, choice }) {
      check();
      if (!host) throw Error("This profile has no conflict journal.");
      return submit(
        async (input: ConflictDecision) => {
          const initial = status.getSnapshot();
          const result = await host.resolve(input);
          // An older host has no position on the receipt. Use the one
          // from command start so an intervening page always wins. The
          // normal post-commit wake still requests fresh local progress.
          const counts = {
            cursor: result.cursor ?? initial.cursor,
            conflicts: result.remaining,
            pending: result.pending,
          };
          // The decision already committed. Bad counters must neither
          // cause a second submission nor outrank future valid positions.
          if (validCounts(counts)) publishLocalCounts(status, initial, counts);
          return result;
        },
        { id, version, choice },
        {
          lane: "conflicts",
          id: "resolve/" + id,
          affects: choice === "restore" ? ["collection"] : [],
        },
      );
    },
  };
}
