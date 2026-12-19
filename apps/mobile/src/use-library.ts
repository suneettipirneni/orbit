import { libraryClock } from "./library-clock";
import { coverAt } from "./deck-index";
import { homeQuery } from "@orbit/study-sync/home";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { useLiveQuery, useQueryError } from "@orbit/sync-client/react";
import { useFocusEffect } from "expo-router";
import { study, message } from "./collection";
import { syncClient } from "./sync";

const clock = libraryClock(() => {
  void library.refresh();
});

// One resource publishes the whole screen. If a grade lands between the
// scheduler and history reads, the client discards the mixed snapshot.
const library = syncClient.preload(
  homeQuery({
    decks: async () => JSON.parse(await study.decks()),
    preferences: async () => JSON.parse(await study.libraryItems()),
    timing: async () => {
      const timing = JSON.parse(await study.studyTiming());
      clock.timing(timing.cutoff);
      return timing;
    },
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

function refreshWhileFocused() {
  const leave = clock.focus();
  if (library.getError() !== undefined) void library.refresh();
  const subscription = AppState.addEventListener("change", (state) => {
    if (state === "active") clock.foreground();
  });
  return () => {
    leave();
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
    const tree = library.getSnapshot()?.decks;
    return tree && coverAt(tree, path);
  }
  return useSyncExternalStore(library.subscribe, snapshot, snapshot);
}
