import { useEventListener } from "@orbit/ui/hooks/use-event-listener";
import { useRef } from "react";

export function useSearchShortcut(scope: "browser" | "library", enabled = true) {
  const input = useRef<HTMLInputElement>(null);
  useEventListener(
    "window",
    "keydown",
    (event) => {
      if (
        event.key !== "/" ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.defaultPrevented ||
        event.isComposing
      )
        return;
      if (
        document.querySelector(
          scope === "library"
            ? '[aria-modal="true"],[role="menu"],[data-slot="popover-content"]'
            : '[data-slot=dialog-content][data-open], [role="dialog"], [role="menu"]',
        )
      )
        return;
      if (
        event.target instanceof Element &&
        event.target.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]')
      )
        return;
      event.preventDefault();
      input.current?.focus();
      if (scope === "browser") input.current?.select();
    },
    { enabled },
  );
  return input;
}
