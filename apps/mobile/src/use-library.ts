import { collection } from "@orbit/study-sync";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { useLiveQuery, useQueryError } from "@orbit/sync-client/react";
import { useFocusEffect } from "expo-router";
import { db, message, type Library } from "./collection";
import { syncClient } from "./sync";

// Library, deck detail and statistics must agree about the same saved
// grade. The native library already includes the tree. Reading it again
// could show a new due count beside progress from the previous sync page.
const library = syncClient.preload(
  collection.queryOptions<Library | null>({
    key: ["library"],
    initialErrorValue: null,
    load: async () => JSON.parse(await db.library()) as Library,
  }),
);

const emptySearches = Object.freeze({}) as Record<string, string>;
// Optional menu contents never block opening the card browser. Share the
// library read and its subscription with the study tab.
function savedSearches() {
  return (library.hasValue && library.getSnapshot()?.savedSearches) || emptySearches;
}
export function useSavedSearches() {
  return useSyncExternalStore(library.subscribe, savedSearches, savedSearches);
}

// The preload covers initial focus. Time alone can change the due count,
// so keep refreshing the shared snapshot while a library screen has focus.
let firstLibraryFocus = true;
function refreshWhileFocused() {
  if (firstLibraryFocus) firstLibraryFocus = false;
  else void library.refresh();
  const timer = setInterval(library.refresh, 60000);
  const subscription = AppState.addEventListener("change", (state) => {
    if (state === "active") void library.refresh();
  });
  return () => {
    clearInterval(timer);
    subscription.remove();
  };
}

export function useLibrary() {
  const data = useLiveQuery(library);
  const failure = useQueryError(library);
  useFocusEffect(refreshWhileFocused);
  return { data, error: failure === undefined ? "" : message(failure), refresh: library.refresh };
}
