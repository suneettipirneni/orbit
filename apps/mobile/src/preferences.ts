import { useSyncExternalStore } from "react";
import { Settings } from "react-native";

// UserDefaults is local to the app. Study preferences follow this device
// when the user switches between an original and a paired collection.
const key = "OrbitStudyPreferences";
export type Preferences = {
  appearance: "auto" | "light" | "dark";
  gallery: boolean;
  haptics: boolean;
  swipe: boolean;
  recent: boolean;
};
const saved = Settings.get(key);
let preferences: Preferences = {
  appearance:
    saved?.appearance === "light" || saved?.appearance === "dark" ? saved.appearance : "auto",
  gallery: Boolean(saved?.gallery ?? true),
  haptics: Boolean(saved?.haptics ?? true),
  swipe: Boolean(saved?.swipe ?? true),
  recent: Boolean(saved?.recent ?? true),
};
const listeners = new Set<() => void>();

function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
}
export function usePreference<K extends keyof Preferences>(name: K) {
  return useSyncExternalStore(subscribe, () => preferences[name]);
}
export function setPreference<K extends keyof Preferences>(name: K, value: Preferences[K]) {
  preferences = { ...preferences, [name]: value };
  Settings.set({ [key]: preferences });
  for (const notify of listeners) notify();
}
