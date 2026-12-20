import { cardRevision, useCardRevision } from "./card-revision";
import { useFocusEffect } from "expo-router";
import { useSyncStatus, useSyncClient } from "@orbit/sync-client/react";
import { startTransition, useCallback, useRef, useState } from "react";
import { cardBrowser, message, type CardPage } from "./collection";

// The focus effect owns one cursor at a time. Keep the last successful page
// during refreshes. Only an explicit clear should replace it with a skeleton.
export function useBrowserPages(
  ready: boolean,
  deck: string | undefined,
  term: string,
  scoped: string,
) {
  const client = useSyncClient();
  const revision = useSyncStatus((state) => state.revision ?? 0);
  const [attempt, reset] = useState(() => new AbortController());
  function refresh() {
    // Reject late pages immediately, before the focus effect cleans up.
    attempt.abort();
    reset(new AbortController());
  }
  const [result, show] = useState<CardPage>();
  const [error, fail] = useState("");
  const loadMore = useRef<(() => void) | undefined>(undefined);
  const rowsRevision = useCardRevision();
  // Only the all-cards list has a stateless cursor that survives losing focus.
  const retained = useRef<
    | { revision: typeof rowsRevision; attempt: AbortController; cursor: CardPage["cursor"] }
    | undefined
  >(undefined);
  useFocusEffect(
    useCallback(() => {
      if (!ready) return;
      const unfiltered = !term && !scoped && !deck;
      const prior = retained.current;
      retained.current = undefined;
      let active = true;
      let cursor: CardPage["cursor"];
      function current() {
        return (
          active &&
          cardRevision() === rowsRevision &&
          !attempt.signal.aborted &&
          (client.getSnapshot().revision ?? 0) === revision
        );
      }
      function fetchPage() {
        if (!current()) return;
        loadMore.current = undefined;
        void readPage().catch((e) => {
          if (current()) {
            retained.current = undefined;
            fail(message(e));
          }
        });
      }
      async function readPage() {
        const continuation = cursor;
        const page = continuation
          ? await cardBrowser.next(continuation)
          : await cardBrowser.browse(term, scoped, deck || null);
        // The native actor closes search cursors when a sync page lands.
        // Drop a late page even if React has yet to clean up this effect.
        if (!current()) {
          if (page.cursor) void cardBrowser.close(page.cursor);
          return;
        }
        cursor = page.cursor;
        if (unfiltered) retained.current = { revision: rowsRevision, attempt, cursor };
        loadMore.current = cursor ? fetchPage : undefined;
        startTransition(() => {
          fail("");
          show((previous) =>
            continuation && previous ? { ...page, rows: previous.rows.concat(page.rows) } : page,
          );
        });
      }
      const timer = term ? setTimeout(fetchPage, 90) : undefined;
      if (unfiltered && prior && prior.revision === rowsRevision && prior.attempt === attempt) {
        cursor = prior.cursor;
        retained.current = prior;
        loadMore.current = cursor ? fetchPage : undefined;
      } else if (!term) void fetchPage();
      return () => {
        active = false;
        clearTimeout(timer);
        loadMore.current = undefined;
        if (cursor) void cardBrowser.close(cursor);
      };
    }, [deck, term, scoped, attempt, ready, revision, rowsRevision, client]),
  );

  return {
    result,
    error,
    more: () => loadMore.current?.(),
    refresh,
    clear() {
      show(undefined);
      refresh();
    },
  };
}
