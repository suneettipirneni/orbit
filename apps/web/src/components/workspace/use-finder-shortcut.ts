import { useEffect } from "react";

export function useFinderShortcut(onOpen: () => void) {
  useEffect(() => {
    function open(event: KeyboardEvent) {
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        event.key.toLowerCase() === "k" &&
        !document.querySelector('[data-slot=dialog-content][data-open], [aria-modal="true"]')
      ) {
        event.preventDefault();
        onOpen();
      }
    }
    window.addEventListener("keydown", open);
    return () => window.removeEventListener("keydown", open);
  }, [onOpen]);
}
