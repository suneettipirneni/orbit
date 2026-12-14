import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardAction,
} from "@orbit/ui/components/ui/card";
import { RefreshCw } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { request } from "../../lib/api";
import { useMutation, useSyncStatus } from "@orbit/react-hooks";
import type { SyncOverview } from "@orbit/contracts";

export function OrbitStatus({ state: initial }: { state: NonNullable<SyncOverview["orbit"]> }) {
  // Use the persisted outbox counts until the session reports its first page.
  const state = useSyncStatus((status) => (status.offline || status.lastSync ? status : initial));
  const retry = useMutation<void, null>(() => request("native", { action: "sync" }));
  return (
    <Card className="mt-7 max-w-5xl">
      <CardHeader>
        <CardTitle>Orbit Sync</CardTitle>
        <CardDescription role="status">
          {state.offline
            ? "Offline · Saved on this Mac"
            : state.pending
              ? "Sending changes…"
              : state.lastSync
                ? "Connected"
                : "Connecting…"}
        </CardDescription>
        <CardAction>
          <Button disabled={retry.pending} action={() => retry.run().catch(() => null)}>
            <RefreshCw />
            Sync now
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <p>
          {state.pending} pending · {state.cursor} changes received
        </p>
        {state.conflicts > 0 && (
          <p role="alert">Conflicting changes preserved for review ({state.conflicts})</p>
        )}
        {retry.error !== undefined && <p role="alert">Couldn’t start sync. Try again.</p>}
        <p className="text-muted-foreground">
          Experimental replica · Attachments and study sets stay on this device.
        </p>
      </CardContent>
    </Card>
  );
}
