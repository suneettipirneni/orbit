// This screen combines a saved state read from disk with live updates
// from the client. On launch the client starts with zeros, even if the
// last session closed with a hundred saved changes waiting to send.
// Prefer the owner's initial counts until live status has evidence of
// work or a connection result. Collection and file progress are separate
// because reaching the latest card can precede its attachments.

import { AttachmentHistory } from "./attachment-history";
import { ConflictNotice } from "./conflict-dialog";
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
import {
  describeInitialMedia,
  describeMediaRecovery,
  describeSyncUpdate,
} from "@orbit/sync-client";
import {
  useMutation,
  useSyncStatus,
  useMediaStatus,
  useSyncPaused,
  useSyncClient,
} from "@orbit/sync-client/react";
import type { SyncOverview } from "@orbit/contracts";

export function MediaStatus() {
  const media = useMediaStatus((state) => state);
  return (
    <>
      <p>
        {describeMediaRecovery(media) ||
          describeInitialMedia(media) ||
          (media.accessDenied
            ? "Attachment sync paused"
            : media.offline
              ? "Attachment sync unavailable"
              : media.pending || media.receiving
                ? "Syncing attachments…"
                : media.lastSync
                  ? "Attachments up to date"
                  : "Checking attachments…")}
      </p>
    </>
  );
}

interface OrbitStatusProps {
  /** Current state of the orbit status. */
  state: NonNullable<SyncOverview["orbit"]>;
}

export function OrbitStatus({ state: initial }: OrbitStatusProps) {
  const paused = useSyncPaused();
  // Use the persisted outbox counts until the session reports its first page.
  const state = useSyncStatus((status) =>
    status.accessDenied || status.offline || status.lastSync || status.cursor || status.pending
      ? status
      : initial,
  );
  const client = useSyncClient();
  const retry = useMutation<void, null>(() => {
    // Retry both channels even if a disconnected host is backing off.
    client.syncNow();
    return request("native", { action: "sync" });
  });
  return (
    <Card className="mt-7 max-w-5xl">
      <CardHeader>
        <CardTitle>Orbit Sync</CardTitle>
        <CardDescription role="status">
          {paused
            ? "Paused on this Mac. Resume in Settings → Account."
            : describeSyncUpdate(state) ||
              (state.accessDenied
                ? "Sync paused. Changes are saved here. Check device approval."
                : state.offline
                  ? "Offline · Saved on this Mac"
                  : state.pending
                    ? "Sending changes…"
                    : state.lastSync
                      ? "Connected"
                      : "Connecting…")}
        </CardDescription>
        <CardAction>
          <Button disabled={paused || retry.pending} action={() => retry.run().catch(() => null)}>
            <RefreshCw />
            Sync now
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <p>
          {paused ? "Transfers paused" : state.pending + " pending"} · {state.cursor} changes
          received
        </p>
        <ConflictNotice initial={state.conflicts} />
        {retry.error !== undefined && <p role="alert">Couldn’t start sync. Try again.</p>}
        {!paused && <MediaStatus />}
        <AttachmentHistory />
        {!!state.lastSync && (
          <p className="text-muted-foreground">
            Last successful sync{" "}
            <time dateTime={new Date(state.lastSync).toISOString()}>
              {new Date(state.lastSync).toLocaleString()}
            </time>
          </p>
        )}
      </CardContent>
    </Card>
  );
}
