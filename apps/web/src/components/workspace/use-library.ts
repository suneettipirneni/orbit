import { use, useEffectEvent, useEffect, useRef, useState } from "react";
import { useValueAction } from "@orbit/react-hooks";
import { getLibrary, request } from "../../lib/api";
import { useStudyDayRefresh } from "./use-study-day-refresh";

export function useLibrary(initial: ReturnType<typeof getLibrary>) {
  const ready = use(initial);
  const [data, setData] = useState(ready.data);
  const [error, setError] = useState(ready.error);
  const reading = useRef<AbortController | null>(null);
  async function refresh() {
    reading.current?.abort();
    const controller = new AbortController();
    reading.current = controller;
    const next = await getLibrary(controller.signal);
    if (controller.signal.aborted) return;
    if (next.data) setData(next.data);
    setError(next.error);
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
      reading.current?.abort();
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
          current && current.profile === data?.profile
            ? { ...current, sidebarCollapsed: collapsed }
            : current,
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
          if (!current || current.profile !== data?.profile) return current;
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
