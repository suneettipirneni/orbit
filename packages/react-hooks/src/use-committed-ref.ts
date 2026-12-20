import { useLayoutEffect, useRef } from "react";

// Long-lived event handlers must never read a speculative render.
export function useCommittedRef<T>(value: T) {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  }, [value]);
  return ref;
}
