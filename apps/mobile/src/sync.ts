import { createSyncClient, type SyncAdapter } from "@orbit/react-hooks";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { db } from "./collection";

// The native actor keeps keys and ciphertext out of the UI. The shared JS
// client controls when to send the next page, including foreground resume.
export const syncClient = createSyncClient({
  conflicts: {
    inspect: async (before) => JSON.parse(await db.orbitConflictPage(before)),
    resolve: async ({ id, version, choice }) =>
      JSON.parse(await db.orbitResolveConflict(id, version, choice)),
  },
});
export const mobileAdapter: SyncAdapter = {
  local: async () => JSON.parse(await db.orbitLocalStatus()),
  media: {
    local: async () => JSON.parse(await db.orbitMediaStatus()),
    async step(wait: boolean) {
      return JSON.parse(await db.syncOrbitMedia(wait));
    },
  },
  async step(wait: boolean) {
    return JSON.parse(await db.syncOrbit(wait));
  },
};
function subscribeToAppState(listener: () => void) {
  const subscription = AppState.addEventListener("change", listener);
  return () => subscription.remove();
}
export function useAppActive() {
  return useSyncExternalStore(subscribeToAppState, () => AppState.currentState !== "background");
}
