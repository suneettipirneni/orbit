import { createSyncClient, type SyncAdapter } from "@orbit/react-hooks";
import { request } from "../../lib/api";
import { publishMedia } from "./review-media";

// Only the primary workspace starts a session. Auxiliary windows share
// the collection owner and receive its invalidations through Electron.
export const client = createSyncClient({
  conflicts: {
    inspect: (before) => request("orbitConflictPage", { before }),
    async resolve(decision) {
      const receipt = await request("orbitResolveConflict", decision);
      if (receipt.changed.length && !window.orbitQuit)
        window.dispatchEvent(new Event("orbit:refresh"));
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
    window.addEventListener("orbit:syncActivity", wake);
    window.addEventListener("online", wake);
    return () => {
      window.removeEventListener("orbit:syncActivity", wake);
      window.removeEventListener("online", wake);
    };
  },
  changed() {
    if (!window.orbitQuit) window.dispatchEvent(new Event("orbit:refresh"));
  },
};
