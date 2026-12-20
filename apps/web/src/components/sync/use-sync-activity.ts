import { useRefreshRevision } from "../../lib/use-refresh-revision";
import { useAsyncRead } from "@orbit/react-hooks";
import { request } from "../../lib/api";

function activity(_: null, signal: AbortSignal) {
  return request("syncActivity", {}, signal);
}
export function useSyncActivity() {
  const revision = useRefreshRevision("orbit:syncActivity");
  return useAsyncRead(activity, null, revision);
}
