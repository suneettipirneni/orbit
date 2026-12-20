// A collection has one study clock. Re-entering a tab must neither scan
// the database nor postpone the next tick indefinitely. Writes still
// invalidate Home through the native table feed, independently of time.
export function libraryClock(refresh: () => void, now = Date.now) {
  const interval = 60_000;
  let started = now();
  let cutoff = Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let viewers = 0;

  function schedule() {
    clearTimeout(timer);
    if (!viewers) return;
    const remaining = Math.min(started + interval, cutoff) - now();
    if (remaining <= 0 || remaining > interval) tick();
    else timer = setTimeout(tick, remaining);
  }
  function tick() {
    started = now();
    cutoff = Infinity;
    refresh();
    schedule();
  }
  return {
    timing(nextDaySeconds: number) {
      // Do not loop on a stale scheduler response crossing the boundary.
      if (nextDaySeconds * 1000 > now()) {
        cutoff = nextDaySeconds * 1000;
        schedule();
      }
    },
    focus() {
      if (++viewers === 1) schedule();
      return () => {
        if (--viewers === 0) clearTimeout(timer);
      };
    },
    foreground: tick,
  };
}
