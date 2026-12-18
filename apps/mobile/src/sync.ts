// The Expo entry drives both relay streams. Only the native owner can
// authenticate requests, commit a page or report a durable local cursor.

import { createExpoAdapter, createExpoProfile } from "@orbit/sync-client/expo";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { db } from "./collection";

export const { client: syncClient, pause: mobilePause, attachments } = createExpoProfile(db);
export const mobileAdapter = createExpoAdapter(db);
function subscribeToAppState(listener: () => void) {
  const subscription = AppState.addEventListener("change", listener);
  return () => subscription.remove();
}
export function useAppActive() {
  return useSyncExternalStore(subscribeToAppState, () => AppState.currentState !== "background");
}
