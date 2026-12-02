import { useEffect, useEffectEvent } from "react";

export function useStudySearchShortcut(open: (term: 0 | 1) => void) {
  const show = useEffectEvent(open);
  useEffect(() => {
    function nativeCommand(event: Event) {
      event.preventDefault();
      show(event instanceof CustomEvent && event.detail ? 1 : 0);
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
      if (!event.repeat) show(event.altKey ? 1 : 0);
    }
    window.addEventListener("orbit:studySearch", nativeCommand);
    window.addEventListener("keydown", shortcut);
    return () => {
      window.removeEventListener("orbit:studySearch", nativeCommand);
      window.removeEventListener("keydown", shortcut);
    };
  }, []);
}
