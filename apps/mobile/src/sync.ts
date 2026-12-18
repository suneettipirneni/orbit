// The Expo entry drives both relay streams. Only the native owner can
// authenticate requests, commit a page or report a durable local cursor.

import { createProfilePause, createSyncClient } from "@orbit/sync-client";
import { createExpoAdapter } from "@orbit/sync-client/expo";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { db } from "./collection";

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
export const mobileAdapter = createExpoAdapter(db);
function subscribeToAppState(listener: () => void) {
  const subscription = AppState.addEventListener("change", listener);
  return () => subscription.remove();
}
export function useAppActive() {
  return useSyncExternalStore(subscribeToAppState, () => AppState.currentState !== "background");
}
