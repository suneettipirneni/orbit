import { useEffect, useState } from "react";
import { useAsyncRead } from "@orbit/react-hooks";
import { request } from "../../lib/api";

function activity(_: null, signal: AbortSignal) {
  return request("syncActivity", {}, signal);
}
export function useSyncActivity() {
  const [revision, refresh] = useState(0);
  useEffect(() => {
    const read = () => refresh((v) => v + 1);
    window.addEventListener("orbit:syncActivity", read);
    return () => window.removeEventListener("orbit:syncActivity", read);
  }, []);
  return useAsyncRead(activity, null, revision);
}
