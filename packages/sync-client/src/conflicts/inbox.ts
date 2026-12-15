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
    async inspect(before = null, cardId) {
      check();
      if (!host) return { entries: [], total: 0, next: null };
      if (cardId === undefined) return host.inspect(before);
      if (!/^[1-9]\d*$/.test(cardId)) throw Error("Invalid review card.");
      const page = await host.inspect(before, cardId);
      // A host from before per-card inspection may silently ignore the
      // second argument. Never offer a restore for a different card.
      if (page.entries.some((entry) => entry.kind !== "review" || entry.subject !== cardId))
        throw Error("This collection could not isolate the card’s saved answers.");
      return page;
    },
    resolve({ id, version, choice }) {
      check();
      if (!host) throw Error("This profile has no conflict journal.");
      return submit(
        async (input: ConflictDecision) => {
          const result = await host.resolve(input);
          const prior = status.getSnapshot();
          status.publish(
            Object.freeze({ ...prior, conflicts: result.remaining, pending: result.pending }),
          );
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
