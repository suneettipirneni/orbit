// The web process can restart on a different port. Store the setting
// with the owner, never in origin-scoped browser storage. A message is
// only a hint to read again. Two tabs can save in either order, and a
// background tab can sleep through the entire exchange.

import { createProfilePause } from "@orbit/react-hooks";
import { request } from "../../lib/api";

let tabs: BroadcastChannel | undefined;
function preference(paused?: boolean) {
  return window.orbitAccount
    ? window.orbitAccount.pause(paused)
    : request("orbitPause", { paused });
}

export const workspacePause = createProfilePause({
  read: () => preference(),
  async write(paused) {
    try {
      if ((await preference(paused)) !== paused) throw Error("Could not save the sync preference.");
    } finally {
      // Even a lost response may have changed the shared preference.
      tabs?.postMessage("refresh");
    }
  },
  subscribe(refresh) {
    if (window.orbitAccount) return () => {};
    const channel = new BroadcastChannel("orbit:transfer-pause");
    tabs = channel;
    channel.onmessage = refresh;
    const visible = () => {
      if (!document.hidden) refresh();
    };
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("online", refresh);
    return () => {
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("online", refresh);
      channel.close();
      tabs = undefined;
    };
  },
});
