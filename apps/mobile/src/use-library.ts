import { collection } from "@orbit/study-sync";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { useLiveQuery, useQueryError } from "@orbit/sync-client/react";
import { type Resource } from "@orbit/sync-client";
import { useFocusEffect } from "expo-router";
import { db, deckTree, message, type Library, type Deck } from "./collection";
import { syncClient } from "./sync";

const library = syncClient.preload(
  collection.queryOptions<Library | null>({
    key: ["library"],
    initialErrorValue: null,
    load: async () => JSON.parse(await db.library()) as Library,
  }),
);

// Reuse the cold library read for the first deck tree. Later refreshes can
// avoid recomputing the library's statistics when only the tree is needed.
let initialDecks = true;
const tree = syncClient.preload(
  collection.queryOptions<Deck[] | null>({
    initialErrorValue: null,
    key: ["decks"],
    load: async () => {
      if (initialDecks) {
        initialDecks = false;
        await library.ready;
        const data = library.getSnapshot();
        if (data) return data.decks;
      }
      return deckTree();
    },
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

export function useLibrary() {
  return useFocusedData(library);
}
export function useDeckTree() {
  return useFocusedData(tree);
}

// The preload already covers initial focus. Refocus and minute boundaries
// also refresh due counts, which can change without a database write.
let firstLibraryFocus = true;
function useFocusedData<T>(handle: Resource<T | null>) {
  const data = useLiveQuery(handle);
  const failure = useQueryError(handle);
  useFocusEffect(() => {
    if (handle.key === library.key && firstLibraryFocus) firstLibraryFocus = false;
    else void handle.refresh();
    const timer = setInterval(handle.refresh, 60000);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void handle.refresh();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  });
  return { data, error: failure === undefined ? "" : message(failure), refresh: handle.refresh };
}
