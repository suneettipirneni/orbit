import { useState } from "react";
import type { Commands } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { request } from "../../lib/api";

export function ServerStatus({ disabled }: { disabled: boolean }) {
  const [state, setState] = useState<{
    pending?: boolean;
    result?: Commands["checkSyncStatus"]["output"];
    error?: string;
  }>({});
  async function check() {
    setState({ pending: true });
    try {
      setState({ result: await request("checkSyncStatus", {}) });
    } catch (error) {
      setState({ error: (error as Error).message });
    }
  }
  return (
    <div className="server-status">
      <span role={state.error ? "alert" : "status"}>
        {state.error || (state.pending ? "Checking…" : state.result?.status || "Server status")}
        {state.result && <small>{new Date(state.result.checked).toLocaleTimeString()}</small>}
      </span>
      <Button variant="outline" disabled={disabled || state.pending} onClick={check}>
        Check status
      </Button>
    </div>
  );
}
