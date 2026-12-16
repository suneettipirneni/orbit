// This adapter is the point where React Native joins the same client
// as the desktop and web apps. Each step asks for one batch of work.
//
//   shared session -> native collection actor -> Rust database
//         ^                 |         |
//         |                 +-- HTTP -+
//         +--- counts and changed flags
//
// React can render the last local state while Swift is waiting for a
// response. A foreground change wakes the shared scheduler. The native
// owner reports the saved position again so the JavaScript view does
// not have to reconstruct which operations finished in the background.

import { createProfileAdapter, createProfilePause, createSyncClient } from "@orbit/sync-client";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { db } from "./collection";

// The native actor keeps keys and ciphertext out of the UI. The shared JS
// client controls when to send the next page, including foreground resume.
export const syncClient = createSyncClient({
  subscribeTables(changed) {
    const listener = db.addListener("onTablesChanged", ({ tables, rows }) => changed(tables, rows));
    return () => listener.remove();
  },
  uploadStatus: async (id) => JSON.parse(await db.orbitUploadStatus(id)),
  conflicts: {
    inspect: async (before, cardId) =>
      JSON.parse(await db.orbitConflictPage(before, cardId ?? null)),
    resolve: async ({ id, version, choice }) =>
      JSON.parse(await db.orbitResolveConflict(id, version, choice)),
  },
});
export const mobilePause = createProfilePause({
  read: () => db.orbitPause(null),
  async write(paused) {
    if ((await db.orbitPause(paused)) !== paused)
      throw Error("Could not save the sync preference.");
  },
});
export const mobileAdapter = createProfileAdapter({
  collection: {
    activeChangeKey: "reviewChanged",
    local: () => db.orbitLocalStatus(),
    step: (wait) => db.syncOrbit(wait),
  },
  media: {
    local: () => db.orbitMediaStatus(),
    step: (wait) => db.syncOrbitMedia(wait),
  },
});
function subscribeToAppState(listener: () => void) {
  const subscription = AppState.addEventListener("change", listener);
  return () => subscription.remove();
}
export function useAppActive() {
  return useSyncExternalStore(subscribeToAppState, () => AppState.currentState !== "background");
}
