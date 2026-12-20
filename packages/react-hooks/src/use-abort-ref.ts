import { useLayoutEffect, useRef } from "react";

// The caller decides whether to supersede or reject concurrent work.
// Abort the active operation as soon as its owner leaves the screen.
export function useAbortRef() {
  const active = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => active.current?.abort(), []);
  return active;
}
