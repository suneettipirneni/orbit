// The Expo entry drives both relay streams. Only the native owner can
// authenticate requests, commit a page or report a durable local cursor.

import {
  createExpoAdapter,
  createExpoProfile,
  installExpoSnapshot,
  selectBinaryCodec,
} from "@orbit/sync-client/expo";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { Buffer } from "react-native-nitro-buffer";
import { db } from "./collection";

export const { client: syncClient, pause: mobilePause, attachments } = createExpoProfile(db);
// Pass a native Buffer implementation explicitly. Other libraries keep
// their own globals and the shared client stays portable to Node and web.
const codec = selectBinaryCodec({}, Buffer);
export const mobileAdapter = createExpoAdapter(db, codec);
export function installSnapshot(mode: "pair" | "rebuild" | "rotate", source: string) {
  return installExpoSnapshot(db, mode, source, codec);
}

function subscribeToAppState(listener: () => void) {
  const subscription = AppState.addEventListener("change", listener);
  return () => subscription.remove();
}
export function useAppActive() {
  return useSyncExternalStore(subscribeToAppState, () => AppState.currentState !== "background");
}
