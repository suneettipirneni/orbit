import { useEffect, useRef, useState } from "react";

/** Anchor to the desktop session clock; pause only the display, never recorded review time. */
export function useReviewTimer(elapsedMs: number, paused: boolean, limitSeconds: number) {
  const clock = useRef<{ elapsedMs: number; origin: number } | null>(null);
  const frozen = useRef<number | null>(null);
  const [seconds, setSeconds] = useState(Math.min(limitSeconds, Math.floor(elapsedMs / 1000)));
  useEffect(() => {
    if (clock.current?.elapsedMs !== elapsedMs)
      clock.current = { elapsedMs, origin: performance.now() - elapsedMs };
    const { origin } = clock.current;
    const elapsed = () =>
      Math.max(0, Math.floor(elapsedMs / 1000), Math.floor((performance.now() - origin) / 1000));
    if (paused) {
      frozen.current ??= elapsed();
      setSeconds(Math.min(limitSeconds, frozen.current));
      return;
    }
    frozen.current = null;
    const update = () => setSeconds(Math.min(limitSeconds, elapsed()));
    update();
    const interval = window.setInterval(update, 250);
    return () => window.clearInterval(interval);
  }, [elapsedMs, paused, limitSeconds]);
  return seconds;
}
