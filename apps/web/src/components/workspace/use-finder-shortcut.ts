import { useEventListener } from "@orbit/ui/hooks/use-event-listener";

export function useFinderShortcut(onOpen: () => void) {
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
  useEventListener("window", "keydown", open);
}
