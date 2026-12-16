import { studySets } from "@orbit/study-sync";
import { useLiveQuery, useQueryError, useSyncClient } from "@orbit/sync-client/react";
import { request } from "../../lib/api";

// The browser and the shelf share the same membership summary, profile
// ticket and start of day. A stale ticket must never target a new profile.
const report = studySets.queryOptions<Awaited<ReturnType<typeof load>> | null>({
  key: ["shelf"],
  refreshWhenInactive: false,
  initialErrorValue: null,
  load,
});
function load(signal: AbortSignal) {
  return request("studySets", {}, signal);
}

export function useShelfReport() {
  const page = useSyncClient().preload(report);
  const data = useLiveQuery(page) ?? undefined;
  const error = useQueryError(page);
  return { data, error: error instanceof Error ? error.message : "" };
}
