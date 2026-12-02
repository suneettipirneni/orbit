import { useEffect, useState } from "react";
import type { SyncActivity } from "@orbit/contracts";
import { request } from "../../lib/api";

export function useSyncActivity() {
  const [state, setState] = useState<{ data?: SyncActivity; error?: string }>({});
  useEffect(() => {
    let sequence = 0;
    function read() {
      const current = ++sequence;
      request("syncActivity", {}).then(
        (data) => {
          if (current === sequence) setState({ data });
        },
        (error: Error) => {
          if (current === sequence) setState({ error: error.message });
        },
      );
    }
    window.addEventListener("orbit:syncActivity", read);
    read();
    return () => {
      sequence++;
      window.removeEventListener("orbit:syncActivity", read);
    };
  }, []);
  return state;
}
