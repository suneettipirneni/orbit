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
    window.addEventListener("orbit:refresh", onRefresh);
    // Showing a freshly loaded hidden Electron window also produces focus.
    // Only re-read on returning from another window.
    const returning = () => window.addEventListener("focus", onRefresh);
    if (document.hasFocus() || !window.orbitQuit) returning();
    else window.addEventListener("blur", returning, { once: true });
    return () => {
      reading.current?.abort();
      window.removeEventListener("orbit:refresh", onRefresh);
      window.removeEventListener("blur", returning);
      window.removeEventListener("focus", onRefresh);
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
