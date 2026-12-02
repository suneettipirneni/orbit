import { useLayoutEffect, useRef } from "react";

export function useInitialFieldFocus(activate: (field: HTMLElement | null) => void, next: boolean) {
  const form = useRef<HTMLFormElement>(null);
  useLayoutEffect(() => {
    const root = form.current;
    if (!root) return;
    const imagePicker = root.querySelector<HTMLButtonElement>("[data-mask-initial]");
    if (imagePicker) {
      imagePicker.focus();
      activate(null);
      return;
    }
    const fields = Array.from(
      root.querySelectorAll<HTMLElement>(".note-field:not([hidden])"),
    ).filter((field) => field.querySelector(".note-field-content:not([hidden])"));
    const initial = (next && fields.find((field) => field.dataset.sticky !== "true")) || fields[0];
    if (!initial) {
      activate(null);
      return;
    }
    function focus() {
      const field = initial.querySelector<HTMLElement>(".note-rich,.note-source");
      if (!field) return false;
      field.focus();
      activate(field.matches(".note-rich") && field.isContentEditable ? field : null);
      return true;
    }
    if (focus()) return;
    // A source field can mount after its neighbors when TipTap loads for the first time.
    const observer = new MutationObserver(() => {
      if (focus()) stop();
    });
    const listeners = new AbortController();
    function stop() {
      observer.disconnect();
      listeners.abort();
    }
    observer.observe(initial, { childList: true, subtree: true });
    for (const type of ["pointerdown", "keydown"])
      root.addEventListener(type, stop, { capture: true, signal: listeners.signal });
    return stop;
  }, [activate, next]);
  return form;
}
