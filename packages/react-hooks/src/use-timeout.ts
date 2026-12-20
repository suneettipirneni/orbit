import { useEffect, useEffectEvent } from "react";

// A new input restarts the deadline. Updating the callback alone does not.
// Pass null for the delay to cancel a pending deadline.
export function useTimeout<T>(input: T, delayMs: number | null, callback: (input: T) => void) {
  const fire = useEffectEvent(callback);
  useEffect(() => {
    if (delayMs === null) return;
    const timer = setTimeout(() => fire(input), delayMs);
    return () => clearTimeout(timer);
  }, [input, delayMs]);
}
