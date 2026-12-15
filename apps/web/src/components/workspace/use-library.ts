import { useEffectEvent, useEffect, useState } from "react";
import { useLiveQuery, useQueryError } from "@orbit/sync-client/react";
import { useValueAction } from "@orbit/react-hooks";
import { request } from "../../lib/api";
import type { LibraryQuery } from "./library-query";
import { useStudyDayRefresh } from "./use-study-day-refresh";

export function useLibrary(library: LibraryQuery) {
  const data = useLiveQuery(library) ?? undefined;
  const failure = useQueryError(library);
  const [actionError, setError] = useState("");
  const error =
    actionError ||
    (failure instanceof Error
      ? failure.message
      : failure === undefined
        ? ""
        : "Unable to load collection.");
  async function refresh() {
    // Focus, study-day changes and host notifications all invalidate the
    // same handle. An in-flight read may predate the latest commit.
    await library.invalidate();
    setError("");
  }
  type Data = NonNullable<typeof data>;
  function setData(change: (value: Data) => Data) {
    library.update((current) => (current ? change(current) : current));
  }
  const onRefresh = useEffectEvent(refresh);
  useStudyDayRefresh(data?.nextDayAt, refresh);
  useEffect(() => {
    let background: number | undefined;
    function refreshNow() {
      window.clearTimeout(background);
      void onRefresh();
    }
    function changed() {
      // A grade also changes the library. Let the active review window read
      // its next card before rebuilding the background deck tree and charts.
      if (!window.orbitQuit || document.hasFocus()) return refreshNow();
      window.clearTimeout(background);
      background = window.setTimeout(refreshNow, 200);
    }
    window.addEventListener("orbit:refresh", changed);
    // Focusing a card iframe blurs the parent window, but the document
    // still has focus. Refreshing on the way back would discard typed input.
    function leaving() {
      if (!document.hasFocus()) window.addEventListener("focus", refreshNow, { once: true });
    }
    window.addEventListener("blur", leaving);
    if (!window.orbitQuit) leaving();
    return () => {
      window.clearTimeout(background);
      window.removeEventListener("orbit:refresh", changed);
      window.removeEventListener("blur", leaving);
      window.removeEventListener("focus", refreshNow);
    };
  }, []);

  const rail = useValueAction(data?.sidebarCollapsed ?? false, async (collapsed, signal) => {
    try {
      await request("setSidebar", { collapsed }, signal);
      if (!signal.aborted)
        setData((current) =>
          current.profile === data?.profile ? { ...current, sidebarCollapsed: collapsed } : current,
        );
    } catch (e) {
      if (!signal.aborted)
        setError(e instanceof Error ? e.message : "Could not save sidebar preference.");
    }
  });
  async function pin(deckId: number, pinned: boolean, signal: AbortSignal) {
    try {
      await request("pinDeck", { deckId, pinned }, signal);
      if (!signal.aborted)
        setData((current) => {
          if (current.profile !== data?.profile) return current;
          const pinnedDecks = current.pinnedDecks.filter((id) => id !== deckId);
          if (pinned) pinnedDecks.push(deckId);
          return { ...current, pinnedDecks };
        });
    } catch (e) {
      if (!signal.aborted) setError(e instanceof Error ? e.message : "Could not pin deck.");
    }
  }
  const visible =
    data && data.sidebarCollapsed !== rail.displayed
      ? { ...data, sidebarCollapsed: rail.displayed }
      : data;
  return {
    data: visible,
    error,
    refresh,
    pin,
    toggleRail: () => rail.change(!rail.displayed),
    setError,
  };
}
