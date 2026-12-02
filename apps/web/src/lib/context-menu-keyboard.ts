import type { KeyboardEvent } from "react";

/** Chromium/Electron does not synthesize a contextmenu event for Shift+F10. */
export function openKeyboardContextMenu(event: KeyboardEvent) {
  if (!(event.key === "ContextMenu" || (event.shiftKey && event.key === "F10"))) return;
  if (!(event.target instanceof HTMLElement)) return;
  event.preventDefault();
  const bounds = event.target.getBoundingClientRect();
  event.target.dispatchEvent(
    new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      button: 2,
      clientX: bounds.left + Math.min(16, bounds.width / 2),
      clientY: bounds.bottom,
    }),
  );
}
