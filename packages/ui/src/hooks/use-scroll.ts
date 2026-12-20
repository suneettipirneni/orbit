import { useLayoutEffect, type RefObject } from "react";
import { useEventListener } from "./use-event-listener";

// Layout changes can move a field's contents without a scroll event.
// Align before paint and follow scrolling without rendering each pixel.
export function useScroll<T extends HTMLElement>(
  ref: RefObject<T | null>,
  sync: (element: T) => void,
) {
  function align() {
    if (ref.current) sync(ref.current);
  }
  useLayoutEffect(() => align());
  useEventListener(ref, "scroll", align);
}
