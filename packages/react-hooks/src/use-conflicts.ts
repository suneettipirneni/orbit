// The pager position and the comparison version solve separate races.
// Moving to an older page changes the read key. A new server decision can
// instead change a comparison on the same page. In that case keep the
// page readable while reloading and submit the exact version the user saw.
// After either outcome return to the newest page because the resolved
// entry may have moved or disappeared while the action was in flight.

import { useCallback, useState } from "react";
import type { ConflictDecision, ConflictEntry } from "@orbit/sync-client";
import { useSyncClient } from "./sync-provider";
import { useSyncStatus } from "./use-live-query";
import { useAsyncRead } from "./use-async-read";
import { useButtonAction } from "./use-button-action";

// Both native and web compare one local page at a time. Keep it visible
// across refreshes, but bind each decision to the version the user saw.
export function useConflicts() {
  const { conflicts } = useSyncClient();
  // A rejected follow-up can extend a comparison without changing its
  // count or the visible card. Recheck the open inbox on cursor progress.
  const revision = useSyncStatus((status) =>
    status.conflicts ? status.cursor + "/" + status.conflicts : "empty",
  );
  const [before, setBefore] = useState<number | null>(null);
  const [attempt, reload] = useState(0);
  const [failure, setFailure] = useState("");
  const { pending, run } = useButtonAction();
  const inspect = useCallback((cursor: number | null) => conflicts.inspect(cursor), [conflicts]);
  const { data, error } = useAsyncRead(inspect, before, revision + "/" + attempt);
  function refresh() {
    setBefore(null);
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
    older: data?.next ? () => setBefore(data.next) : undefined,
    newest: before !== null ? refresh : undefined,
  };
}
