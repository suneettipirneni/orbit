import { useSyncExternalStore } from "react";

const commands = [
  "bold",
  "italic",
  "underline",
  "insertUnorderedList",
  "insertOrderedList",
] as const;

function subscribe(update: () => void) {
  document.addEventListener("selectionchange", update);
  document.addEventListener("input", update);
  return () => {
    document.removeEventListener("selectionchange", update);
    document.removeEventListener("input", update);
  };
}

export function useActiveFormats(field: HTMLElement | null) {
  const formats = useSyncExternalStore(subscribe, () => {
    const selection = window.getSelection();
    if (!field || !selection || !field.contains(selection.anchorNode)) return 0;
    return commands.reduce(
      (value, command, index) => value | (document.queryCommandState(command) ? 1 << index : 0),
      0,
    );
  });
  return (command: (typeof commands)[number]) =>
    Boolean(formats & (1 << commands.indexOf(command)));
}
