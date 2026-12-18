import { homeQuery } from "@orbit/study-sync/home";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { useLiveQuery, useQueryError } from "@orbit/sync-client/react";
import { useFocusEffect } from "expo-router";
import { db, study, message } from "./collection";
import { syncClient } from "./sync";

// One resource publishes the whole screen. If a grade lands between the
// scheduler and history reads, the client discards the mixed snapshot.
const library = syncClient.preload(
  homeQuery({
    decks: async () => JSON.parse(await db.decks()),
    preferences: async () => JSON.parse(await study.libraryItems()),
    timing: async () => JSON.parse(await study.studyTiming()),
    reviews: async (boundaries) => JSON.parse(await study.reviewDays(boundaries)),
    forecast: async (today, cutoff) => JSON.parse(await study.scheduledCounts(today, cutoff)),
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

// Browser and review rows carry a deck path, not the Home tree. Subscribe
// to the one matching cover so a row never needs a second database read.
export function useDeckCover(path: string) {
  function snapshot() {
    if (!library.hasValue) return;
    let siblings = library.getSnapshot()?.decks;
    let art;
    for (const part of path.split("::")) {
      const deck = siblings?.find((row) => row.name === part);
      if (!deck) break;
      art = deck.art ?? deck.inheritedArt;
      siblings = deck.children;
    }
    return art;
  }
  return useSyncExternalStore(library.subscribe, snapshot, snapshot);
}
