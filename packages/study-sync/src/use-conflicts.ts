// The pager position and the comparison version solve separate races.
// Moving to an older page changes the read key. A new server decision can
// instead change a comparison on the same page. In that case keep the
// page readable while reloading and submit the exact version the user saw.
// After either outcome return to the newest page because the resolved
// entry may have moved or disappeared while the action was in flight.

import { useState } from "react";
import type { ConflictDecision } from "@orbit/sync-client";
import type { ConflictEntry } from "@orbit/contracts/study-conflicts";
import { useSyncClient, useSyncStatus } from "@orbit/sync-client/react";
import { useAsyncRead, useButtonAction } from "@orbit/react-hooks";
import { inspectStudyConflicts } from "./inspect.ts";

async function inspect([conflicts, before, cardId, empty]: readonly [
  Parameters<typeof inspectStudyConflicts>[0],
  number | null,
  string | undefined,
  boolean,
]) {
  return empty
    ? { entries: [], total: 0, next: null }
    : inspectStudyConflicts(conflicts, before, cardId);
}

// Both native and web compare one local page at a time. Keep it visible
// across refreshes, but bind each decision to the version the user saw.
export function useConflicts(cardId?: string, externalRevision?: number) {
  const { conflicts } = useSyncClient();
  // A rejected follow-up can extend a comparison without changing its
  // count or the visible card. Recheck the open inbox on cursor progress.
  const revision = useSyncStatus((status) =>
    status.conflicts ? status.cursor + "/" + status.conflicts : "empty",
  );
  // Store the scope alongside the cursor. Reusing card A's page boundary
  // while moving to B would make B's newest answers appear to be missing.
  const [page, setPage] = useState<{ cardId?: string; before: number | null }>();
  const before = page?.cardId === cardId ? (page?.before ?? null) : null;
  const [attempt, reload] = useState(0);
  const [failure, setFailure] = useState("");
  const { pending, run } = useButtonAction();
  // Most profiles have nothing to compare. Skip the native bridge in
  // that case. A detached inspector has no sync session, so it passes
  // the revision from its owning window and reads the local page directly.
  const empty = cardId !== undefined && externalRevision === undefined && revision === "empty";
  const { data, error } = useAsyncRead(
    inspect,
    [conflicts, before, cardId, empty] as const,
    [revision, externalRevision, attempt].join("/"),
  );
  function refresh() {
    setPage(undefined);
    reload((n) => n + 1);
  }
  function decide(entry: ConflictEntry, choice: ConflictDecision["choice"]) {
    return run(async (signal) => {
      setFailure("");
      try {
        await conflicts.resolve({ id: entry.id, version: entry.version, choice });
      } catch {
        if (!signal.aborted)
          setFailure("Couldn’t save that choice. Check the latest versions and try again.");
      }
      if (!signal.aborted) refresh();
    });
  }
  return {
    data,
    pending,
    decide,
    refresh,
    error: failure || error,
    older: data?.next ? () => setPage({ cardId, before: data.next }) : undefined,
    newest: before !== null ? refresh : undefined,
  };
}
