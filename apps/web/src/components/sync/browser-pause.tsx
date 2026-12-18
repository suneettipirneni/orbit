import { useProfilePause } from "@orbit/sync-client/react";
import { Button } from "@orbit/ui/button";
import { Pause, Play, RefreshCw } from "lucide-react";

// Only paired web workspaces need this control. Desktop already has
// Preferences and unpaired collections never contact a relay.
export function BrowserPause() {
  const { state, setPaused, retry } = useProfilePause();
  if (state === "unpaired" || state === "loading") return null;
  const Icon = state === "running" ? Pause : state === "paused" ? Play : RefreshCw;
  return (
    <Button
      variant="ghost"
      size="sm"
      className="justify-start"
      disabled={state === "saving"}
      onClick={() => (state === "error" ? retry() : void setPaused(state === "running"))}
    >
      <Icon aria-hidden="true" />
      {state === "error"
        ? "Check sync setting"
        : state === "saving"
          ? "Saving…"
          : state === "paused"
            ? "Resume sync"
            : "Pause sync"}
    </Button>
  );
}
