import {
  describeInitialMedia,
  describeMediaRecovery,
  describeSyncUpdate,
} from "@orbit/sync-client";
import {
  useMediaStatus,
  usePendingNotice,
  useSyncPaused,
  useProfilePause,
  useSyncClient,
  useSyncStatus,
} from "@orbit/sync-client/react";
import { Button } from "@orbit/ui/button";

// Browser-only workspaces have no desktop Sync settings screen. Keep
// studying available and let the owner restore access out of band.
export function AccessNotice() {
  const client = useSyncClient();
  const update = useSyncStatus(describeSyncUpdate);
  const mediaRecovery = useMediaStatus(describeMediaRecovery);
  const recovery = update || mediaRecovery;
  const denied = useSyncStatus((s) => s.accessDenied);
  const mediaDenied = useMediaStatus((s) => s.accessDenied);
  const notice = usePendingNotice();
  const progress = useMediaStatus(describeInitialMedia);
  const paused = useSyncPaused();
  const pause = useProfilePause();
  if (pause.state === "error")
    return (
      <div role="alert" className="my-3 text-sm">
        Transfers paused. Couldn’t verify the saved setting.{" "}
        <Button size="sm" variant="outline" onClick={pause.retry}>
          Retry
        </Button>
      </div>
    );
  if (paused)
    return (
      <p role="status" className="my-3 text-sm text-muted-foreground">
        {window.orbitAccount
          ? "Sync paused on this Mac. Resume in Settings → Account."
          : notice || "Sync paused. Changes stay in this workspace."}
      </p>
    );
  if (!recovery && !denied && !mediaDenied)
    return (
      <>
        {notice && (
          <p role="status" className="my-3 text-sm text-muted-foreground">
            {notice}
          </p>
        )}
        {progress && <p className="my-3 text-sm text-muted-foreground">{progress}</p>}
      </>
    );
  return (
    <div className="my-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-3 text-sm">
      <span role="status">
        {recovery ||
          "Sync paused. Changes are saved here. Check device approval with your sync host or in your Orbit Sync account."}
      </span>
      <Button size="sm" variant="outline" action={client.syncNow}>
        Retry sync
      </Button>
    </div>
  );
}
