import { useSyncExternalStore } from "react";
import { syncClient } from "./sync";

// Unfiltered pages and recent cards change on writes, not on tab focus.
// Listen to both the native table feed (including local-only edits) and
// replica invalidations. Don't fetch hidden pages when a grade arrives.
const rows = syncClient.preload({
  key: "mobile-card-revision",
  dependencies: [
    "collection",
    "cards",
    "notes",
    "decks",
    "notetypes",
    "fields",
    "templates",
    "tags",
  ],
  load: () => Symbol(),
});

export function cardRevision() {
  return rows.hasValue ? rows.getSnapshot() : undefined;
}

export function useCardRevision() {
  return useSyncExternalStore(rows.subscribe, cardRevision);
}
