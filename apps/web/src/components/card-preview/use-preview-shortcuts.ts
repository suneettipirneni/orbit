import { useEventListener } from "@orbit/ui/hooks/use-event-listener";

export function usePreviewShortcuts(
  move: (direction: number) => void,
  enabled: boolean,
  replay: () => void,
  toggleBackOnly: () => void,
) {
  function keydown(event: KeyboardEvent) {
    if (
      event.defaultPrevented ||
      event.repeat ||
      event.isComposing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;
    if (
      event.target instanceof Element &&
      event.target.closest("input,textarea,select,[contenteditable]")
    )
      return;
    if (event.key === "b") {
      event.preventDefault();
      toggleBackOnly();
    } else if (event.key === "r") {
      event.preventDefault();
      replay();
    } else if (
      enabled &&
      (event.key === "ArrowLeft" ||
        event.key === "ArrowRight" ||
        (event.key === "Enter" &&
          !(event.target instanceof Element && event.target.closest("button,a"))))
    ) {
      event.preventDefault();
      move(event.key === "ArrowLeft" ? -1 : 1);
    }
  }
  useEventListener("window", "keydown", keydown);
}
