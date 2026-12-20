import { useLayoutEffect, useEffectEvent } from "react";

import type { RefObject } from "react";

// Observe the optional container as well when its size can change
// independently of its child (for example the search input's form).
export function useResizeObserver<T extends Element>(
  ref: RefObject<T | null>,
  measure: (node: T, entry: ResizeObserverEntry) => void,
  container?: "parent" | "form",
) {
  const resize = useEffectEvent(measure);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => resize(node, entry));
    observer.observe(node);
    const parent =
      container === "parent" ? node.parentElement : container && node.closest(container);
    if (parent) observer.observe(parent);
    return () => observer.disconnect();
  }, [ref, container]);
}
