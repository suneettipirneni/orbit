import { useEffect, useEffectEvent } from "react";

/** Refresh at the scheduler boundary, including after sleep or a clock change. */
export function useStudyDayRefresh(nextDayAt: number | undefined, refresh: () => Promise<void>) {
  const onRefresh = useEffectEvent(refresh);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    if (!nextDayAt || !Number.isFinite(nextDayAt)) return;
    const boundary = nextDayAt * 1000;
    let timer: ReturnType<typeof setTimeout>;
    function schedule() {
      const remaining = boundary - Date.now();
      // Check the wall clock at least once a minute; retry failures without spinning.
      timer = setTimeout(check, remaining > 0 ? Math.min(remaining + 250, 60_000) : 60_000);
    }
    function check() {
      clearTimeout(timer);
      schedule();
      if (Date.now() >= boundary) void onRefresh();
    }
    function visible() {
      if (document.visibilityState === "visible") check();
    }
    check();
    document.addEventListener("visibilitychange", visible, { signal });
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [nextDayAt]);
}
