import { createSyncClient, type SyncAdapter } from "@orbit/react-hooks";
import { request } from "../../lib/api";
import { publishMedia } from "./review-media";

// Browser tabs share the local database. The one that advances the cursor
// may not be the one showing a card. Send a wake-up only, never card data.
let tabs: BroadcastChannel | undefined;
function refresh(reviewChanged = true) {
  window.dispatchEvent(
    new CustomEvent("orbit:refresh", {
      detail: reviewChanged ? null : "workspace",
    }),
  );
}
function notifyLocalCommit(event: Event) {
  const workspace = (event as CustomEvent).detail === "workspace";
  tabs?.postMessage(workspace ? "workspaceCommit" : "commit");
}
function changed(_keys?: readonly string[], reviewChanged = true) {
  if (window.orbitQuit) return;
  refresh(reviewChanged);
  tabs?.postMessage(reviewChanged ? "refresh" : "workspace");
}

// Only the primary workspace starts a session. Auxiliary windows share
// the collection owner and receive its invalidations through Electron.
export const client = createSyncClient({
  conflicts: {
    inspect: (before) => request("orbitConflictPage", { before }),
    async resolve(decision) {
      const receipt = await request("orbitResolveConflict", decision);
      if (receipt.changed.length) changed();
      return receipt;
    },
  },
});
export const adapter: SyncAdapter = {
  local: () => request("orbitLocalStatus", {}),
  media: {
    local: () => request("orbitMediaStatus", {}),
    changed: publishMedia,
    step: (wait, signal) => request("orbitMediaStep", { wait }, signal),
    subscribe(_wake, online) {
      window.addEventListener("online", online);
      return () => window.removeEventListener("online", online);
    },
  },
  step: (wait, signal) => request("orbitSyncStep", { wait }, signal),
  subscribe(wake, online) {
    if (!window.orbitQuit) {
      tabs = new BroadcastChannel("orbit:collection");
      window.addEventListener("orbit:localCommit", notifyLocalCommit);
      tabs.onmessage = ({ data }) => {
        // An edit can commit in a tab whose connection is suspended.
        // Wake another uploader without bouncing incoming receipts back.
        if (data === "commit" || data === "workspaceCommit") wake();
        refresh(data !== "workspace" && data !== "workspaceCommit");
      };
    }
    window.addEventListener("orbit:syncActivity", wake);
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("orbit:localCommit", notifyLocalCommit);
      tabs?.close();
      tabs = undefined;
      window.removeEventListener("orbit:syncActivity", wake);
      window.removeEventListener("online", online);
    };
  },
  changed,
};
