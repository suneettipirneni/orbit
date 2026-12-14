import { createSyncClient, type SyncAdapter } from "@orbit/react-hooks";
import { request } from "../../lib/api";

// Only the primary workspace starts a session. Auxiliary windows share
// the collection owner and receive its invalidations through Electron.
export const client = createSyncClient();
export const adapter: SyncAdapter = {
  media: {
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
