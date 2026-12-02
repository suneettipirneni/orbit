import { useEffect, useEffectEvent, useRef } from "react";
import type { BrowserMode, BrowserResults } from "./use-card-search";
import type { NoteEditorTarget } from "@orbit/contracts";

type Destination = "search" | "results" | "note";
const searchCommand = "browser-go-search";
const resultCommands = "browser-go-results browser-go-note";

export function useBrowserFocus({
  mode,
  result,
  selected,
  blocked,
  closeInspector,
  edit,
}: {
  mode: BrowserMode;
  result?: BrowserResults;
  selected?: number;
  blocked: boolean;
  closeInspector: () => void;
  edit: (target: NoteEditorTarget) => void;
}) {
  const requestedFocus = useRef<HTMLElement | null>(null);
  const commands = blocked
    ? undefined
    : result?.rows.length
      ? searchCommand + " " + resultCommands
      : searchCommand;
  function resultTarget() {
    const id = selected ?? result?.rows[0]?.id;
    return document.getElementById((mode === "cards" ? "card-" : "note-") + id);
  }
  function returnFocus() {
    const target =
      requestedFocus.current ?? resultTarget() ?? document.getElementById("card-search");
    requestedFocus.current = null;
    if (target instanceof HTMLInputElement) target.select();
    return target;
  }
  const navigate = useEffectEvent((destination: Destination) => {
    const modal = Array.from(
      document.querySelectorAll('[role="dialog"][data-open], [role="alertdialog"][data-open]'),
    ).at(-1);
    const command = "browser-go-" + destination;
    if (
      !commands?.split(" ").includes(command) ||
      !(modal ?? document).querySelector('[data-workspace-events~="' + command + '"]')
    )
      return false;
    const focusedRow = document.activeElement?.closest<HTMLElement>("[data-browser-row]");
    if (destination === "note") {
      const id = focusedRow
        ? Number(focusedRow.dataset.browserRow)
        : (selected ?? result?.rows[0]?.id);
      if (id === undefined) return false;
      edit(mode === "cards" ? { cardId: id } : { noteId: id });
    } else {
      const target =
        destination === "search"
          ? document.getElementById("card-search")
          : (!modal && document.querySelector<HTMLElement>('.card-grid tbody [tabindex="0"]')) ||
            resultTarget();
      if (!target) return false;
      if (modal) {
        requestedFocus.current = target;
        closeInspector();
      } else {
        target.focus();
        if (target instanceof HTMLInputElement) target.select();
      }
    }
    return true;
  });
  useEffect(() => {
    function command(event: Event) {
      const id = (event as CustomEvent<string>).detail;
      if (id === searchCommand) navigate("search");
      else if (id === "browser-go-results") navigate("results");
      else if (id === "browser-go-note") navigate("note");
    }
    function shortcut(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        !(event.ctrlKey || event.metaKey) ||
        document.querySelector('[role="menu"],[role="listbox"]')
      )
        return;
      const destination =
        !event.shiftKey && event.code === "KeyF"
          ? "search"
          : event.shiftKey && event.code === "KeyL"
            ? "results"
            : event.shiftKey && event.code === "KeyE"
              ? "note"
              : undefined;
      if (destination && navigate(destination)) event.preventDefault();
    }
    window.addEventListener("orbit:workspace-command", command);
    window.addEventListener("keydown", shortcut);
    return () => {
      window.removeEventListener("orbit:workspace-command", command);
      window.removeEventListener("keydown", shortcut);
    };
  }, []);
  return { commands, returnFocus };
}
