import { useCallback, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { readResult, useLiveQuery, type Resource, type ReadResult } from "@orbit/react-hooks";
import { useFocusEffect } from "expo-router";
import { db, deckTree, type Library } from "./collection";
import { syncClient } from "./sync";

const library = syncClient.preload({
  key: "library",
  dependencies: ["collection"],
  load: () => readResult(db.library().then((raw) => JSON.parse(raw) as Library)),
});

// Reuse the cold library read for the first deck tree. Later refreshes can
// avoid recomputing the library's statistics when only the tree is needed.
let initialDecks = true;
const tree = syncClient.preload({
  key: "decks",
  dependencies: ["collection"],
  load: async () => {
    if (initialDecks) {
      initialDecks = false;
      await library.ready;
      const data = library.getSnapshot().data;
      if (data) return { data: data.decks, error: undefined };
    }
    return readResult(deckTree());
  },
});

const emptySearches = Object.freeze({}) as Record<string, string>;
// Optional menu contents never block opening the card browser. Share the
// library read and its subscription with the study tab.
function savedSearches() {
  return (library.hasValue && library.getSnapshot().data?.savedSearches) || emptySearches;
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
function useFocusedData<T>(handle: Resource<ReadResult<T>>) {
  const result = useLiveQuery(handle);
  useFocusEffect(
    useCallback(() => {
      if (handle.key === "library" && firstLibraryFocus) firstLibraryFocus = false;
      else void handle.refresh();
      const timer = setInterval(handle.refresh, 60000);
      const subscription = AppState.addEventListener("change", (state) => {
        if (state === "active") void handle.refresh();
      });
      return () => {
        clearInterval(timer);
        subscription.remove();
      };
    }, [handle]),
  );
  return { data: result.data, error: result.error ?? "", refresh: handle.refresh };
}
