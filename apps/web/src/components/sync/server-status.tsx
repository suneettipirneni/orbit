import { Skeleton } from "@orbit/ui/components/ui/skeleton";
import { readResult, type ReadResult } from "@orbit/react-hooks";
import { Read } from "../../lib/async-content";
import { useOptimistic, useState } from "react";
import type { Commands } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { request } from "../../lib/api";

interface ServerStatusProps {
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
}

export function ServerStatus({ disabled }: ServerStatusProps) {
  const [last, setLast] = useState<Promise<ReadResult<Commands["checkSyncStatus"]["output"]>>>();
  const [source, show] = useOptimistic(last);
  async function check(signal: AbortSignal) {
    const response = readResult(request("checkSyncStatus", {}, signal));
    show(response);
    await response;
    if (!signal.aborted) setLast(response);
  }
  function display(result: Commands["checkSyncStatus"]["output"]) {
    return (
      <>
        {result.status}
        <small>{new Date(result.checked).toLocaleTimeString()}</small>
      </>
    );
  }
  return (
    <div className="server-status">
      <span role="status">
        {source ? (
          <Read
            source={source}
            fallback={
              <Skeleton role="status" aria-label="Checking server status" className="h-3 w-24" />
            }
          >
            {display}
          </Read>
        ) : (
          "Server status"
        )}
      </span>
      <Button variant="outline" disabled={disabled} action={check}>
        Check status
      </Button>
    </div>
  );
}
