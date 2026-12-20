import { useEffect, useRef, useState } from "react";

/** Anchor to the desktop session clock; pause only the display, never recorded review time. */
export function useReviewTimer(elapsedMs: number, paused: boolean, limitSeconds: number) {
  const origin = useRef(0);
  const frozen = useRef<number | null>(null);
  const [seconds, setSeconds] = useState(Math.min(limitSeconds, Math.floor(elapsedMs / 1000)));
  useEffect(() => {
    origin.current = performance.now() - elapsedMs;
  }, [elapsedMs]);
  useEffect(() => {
    const elapsed = () =>
      Math.max(
        0,
        Math.floor(elapsedMs / 1000),
        Math.floor((performance.now() - origin.current) / 1000),
      );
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
