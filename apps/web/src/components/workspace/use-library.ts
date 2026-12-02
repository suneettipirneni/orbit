import { useEffectEvent, useEffect, useRef, useState } from "react";
import { getLibrary, request } from "../../lib/api";
import { useStudyDayRefresh } from "./use-study-day-refresh";

export function useLibrary() {
  const [data, setData] = useState<Awaited<ReturnType<typeof getLibrary>>>();
  const [error, setError] = useState("");
  const generation = useRef(0);
  function refresh() {
    const current = ++generation.current;
    return getLibrary().then(
      (next) => {
        if (current === generation.current) {
          setData(next);
          setError("");
        }
      },
      (error) => {
        if (current === generation.current)
          setError(error instanceof Error ? error.message : "Unable to load collection.");
      },
    );
  }
  const onRefresh = useEffectEvent(refresh);
  useStudyDayRefresh(data?.nextDayAt, refresh);
  useEffect(() => {
    void onRefresh();
    window.addEventListener("orbit:refresh", onRefresh);
    window.addEventListener("focus", onRefresh);
    return () => {
      window.removeEventListener("orbit:refresh", onRefresh);
      window.removeEventListener("focus", onRefresh);
    };
  }, []);
  async function toggleRail() {
    if (!data) return;
    const collapsed = !data.sidebarCollapsed;
    try {
      await request("setSidebar", { collapsed });
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save sidebar preference.");
    }
  }
  return { data, error, refresh, toggleRail, setError };
}
