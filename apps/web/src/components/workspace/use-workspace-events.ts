import { useEventListener } from "@orbit/ui/hooks/use-event-listener";
import { useBrowserNavigation } from "./use-browser-navigation";
import { useEffect, type Dispatch } from "react";
import type { NativeAction } from "@orbit/contracts";
import { wideQuery, type NavigationAction } from "./navigation";

function useCommand(event: `orbit:${string}`, run: (event: Event) => void) {
  useEventListener("window", event, (e) => {
    if (!document.querySelector("[data-slot=dialog-content][data-open]")) run(e);
  });
}

export function useWorkspaceEvents(
  dispatch: Dispatch<NavigationAction>,
  native: (action: NativeAction) => void,
  canStudy: boolean,
) {
  useBrowserNavigation(dispatch);
  useCommand("orbit:addNote", () => native("addNote"));
  useCommand("orbit:import", () => native("import"));
  useCommand("orbit:export", () => native("export"));
  useCommand("orbit:newDeck", () => dispatch({ type: "create", open: true }));
  useCommand("orbit:fields", () => dispatch({ type: "fields", open: true }));
  useCommand("orbit:savedSearches", () => dispatch({ type: "savedSearches", open: true }));
  useCommand("orbit:noteTypes", () => dispatch({ type: "navigate", screen: "Note types" }));
  useCommand("orbit:collectionTools", () =>
    dispatch({ type: "navigate", screen: "Collection tools" }),
  );
  useCommand("orbit:collectionMedia", () =>
    dispatch({ type: "navigate", screen: "Collection media" }),
  );
  useCommand("orbit:sync", () => dispatch({ type: "navigate", screen: "Sync" }));
  useCommand("orbit:backups", () => dispatch({ type: "navigate", screen: "Backups" }));
  useCommand("orbit:statistics", () => dispatch({ type: "navigate", screen: "Statistics" }));
  useCommand("orbit:settings", () => dispatch({ type: "navigate", screen: "Settings" }));
  useCommand("orbit:filteredDeck", (event) => {
    const browserSearch = new CustomEvent("orbit:studySearch", {
      cancelable: true,
      detail: event instanceof CustomEvent && event.detail?.second === true,
    });
    if (window.dispatchEvent(browserSearch)) dispatch({ type: "builder" });
  });
  useEventListener("window", "orbit:study", () => {
    const modal = Array.from(
      document.querySelectorAll<HTMLElement>('[role="dialog"][data-open]'),
    ).at(-1);
    if (modal) {
      if (modal.matches(".layout-dialog"))
        modal.querySelector<HTMLButtonElement>("button[data-layout-save]:enabled")?.click();
      else if (modal.matches(".note-editor"))
        modal
          .querySelector<HTMLFormElement>(".note-form:has(button[type=submit]:enabled)")
          ?.requestSubmit();
      return;
    }
    if (canStudy) native("study");
  });
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    const media = window.matchMedia(wideQuery);
    const resize = () => dispatch({ type: "resize", wide: media.matches });
    media.addEventListener("change", resize, { signal });
    return () => controller.abort();
  }, [dispatch]);
}
