import { useLayoutEffect, useRef } from "react";
import type { BrowserMode } from "./use-card-search";

export function useResultFocus(
  mode: BrowserMode,
  id: number | undefined,
  edge: "first" | "last" | undefined,
  wide: boolean,
) {
  const pending = useRef(false);
  useLayoutEffect(() => {
    if (!pending.current || edge) return;
    pending.current = false;
    if (id === undefined) return;
    // A compact inspector owns keyboard focus while its drawer is open.
    if (wide) document.getElementById((mode === "cards" ? "card-" : "note-") + id)?.focus();
    else if (
      !document.activeElement?.closest(
        '.detail-drawer [aria-label="Navigate results"] button:enabled',
      )
    )
      document
        .querySelector<HTMLElement>('.detail-drawer [aria-label="Navigate results"] button:enabled')
        ?.focus();
  });
  return () => {
    pending.current = true;
  };
}
