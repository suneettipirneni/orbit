import { useEffect, useEffectEvent, useState } from "react";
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
    await library.refresh();
    setError("");
  }
  type Data = NonNullable<typeof data>;
  function setData(change: (value: Data) => Data) {
    library.update((current) => (current ? change(current) : current));
  }

  useStudyDayRefresh(data?.nextDayAt, refresh);
  const onRefresh = useEffectEvent(refresh);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    function refreshNow() {
      void onRefresh();
    }
    // Focusing a card iframe blurs the parent window, but the document
    // still has focus. Refreshing on the way back would discard typed input.
    function leaving() {
      if (!document.hasFocus())
        window.addEventListener("focus", refreshNow, { once: true, signal });
    }
    window.addEventListener("blur", leaving, { signal });
    if (!window.orbitQuit) leaving();
    return () => controller.abort();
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
