import { createSyncClient, type SyncAdapter } from "@orbit/react-hooks";
import { request } from "../../lib/api";
import { publishMedia } from "./review-media";

// Browser tabs share the local database. The one that advances the cursor
// may not be the one showing a card. Send a wake-up only, never card data.
let tabs: BroadcastChannel | undefined;
function refresh() {
  window.dispatchEvent(new Event("orbit:refresh"));
}
export function notifyReviewCommit() {
  tabs?.postMessage("commit");
}
function changed() {
  if (window.orbitQuit) return;
  refresh();
  tabs?.postMessage("refresh");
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
    subscribe(wake) {
      window.addEventListener("online", wake);
      return () => window.removeEventListener("online", wake);
    },
  },
  step: (wait, signal) => request("orbitSyncStep", { wait }, signal),
  subscribe(wake) {
    if (!window.orbitQuit) {
      tabs = new BroadcastChannel("orbit:collection");
      tabs.onmessage = ({ data }) => {
        // A grade can commit in a tab whose connection is suspended.
        // Wake another uploader without bouncing incoming receipts back.
        if (data === "commit") wake();
        refresh();
      };
    }
    window.addEventListener("orbit:syncActivity", wake);
    window.addEventListener("online", wake);
    return () => {
      tabs?.close();
      tabs = undefined;
      window.removeEventListener("orbit:syncActivity", wake);
      window.removeEventListener("online", wake);
    };
  },
  changed,
};
