import { useEventListener } from "@orbit/ui/hooks/use-event-listener";

export function useStudySearchShortcut(open: (term: 0 | 1) => void) {
  function nativeCommand(event: Event) {
    event.preventDefault();
    open(event instanceof CustomEvent && event.detail ? 1 : 0);
  }
  function shortcut(event: KeyboardEvent) {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.shiftKey ||
      !(event.metaKey || event.ctrlKey) ||
      event.code !== "KeyG" ||
      document.querySelector('[role="dialog"][data-open], [role="menu"]')
    )
      return;
    event.preventDefault();
    if (!event.repeat) open(event.altKey ? 1 : 0);
  }
  useEventListener("window", "orbit:studySearch", nativeCommand);
  useEventListener("window", "keydown", shortcut);
}
