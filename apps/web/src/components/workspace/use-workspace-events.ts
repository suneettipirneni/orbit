import { useBrowserNavigation } from "./use-browser-navigation";
import { useEffect, useEffectEvent, type Dispatch } from "react";
import type { NativeAction } from "@orbit/contracts";
import { wideQuery, type NavigationAction } from "./navigation";

export function useWorkspaceEvents(
  dispatchAction: Dispatch<NavigationAction>,
  native: (action: NativeAction) => void,
  canStudy: boolean,
) {
  useBrowserNavigation(dispatchAction);
  const dispatch = useEffectEvent(dispatchAction);
  const add = useEffectEvent(() => {
    if (!document.querySelector("[data-slot=dialog-content][data-open]")) native("addNote");
  });
  const importFile = useEffectEvent(() => {
    if (!document.querySelector("[data-slot=dialog-content][data-open]")) native("import");
  });
  const exportFile = useEffectEvent(() => {
    if (!document.querySelector("[data-slot=dialog-content][data-open]")) native("export");
  });
  const study = useEffectEvent(() => {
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
    const media = window.matchMedia(wideQuery);
    const resize = () => dispatch({ type: "resize", wide: media.matches });
    const noteTypes = () => {
      if (!document.querySelector("[data-slot=dialog-content][data-open]"))
        dispatch({ type: "navigate", screen: "Note types" });
    };
    const fields = () => {
      if (!document.querySelector("[data-slot=dialog-content][data-open]"))
        dispatch({ type: "fields", open: true });
    };
    const newDeck = () => {
      if (!document.querySelector("[data-slot=dialog-content][data-open]"))
        dispatch({ type: "create", open: true });
    };
    const filteredDeck = (event: Event) => {
      if (document.querySelector("[data-slot=dialog-content][data-open]")) return;
      const browserSearch = new CustomEvent("orbit:studySearch", {
        cancelable: true,
        detail: event instanceof CustomEvent && event.detail?.second === true,
      });
      if (window.dispatchEvent(browserSearch)) dispatch({ type: "builder" });
    };
    const savedSearches = () => {
      if (!document.querySelector("[data-slot=dialog-content][data-open]"))
        dispatch({ type: "savedSearches", open: true });
    };
    const collectionMedia = () => {
      if (!document.querySelector("[data-slot=dialog-content][data-open]"))
        dispatch({ type: "navigate", screen: "Collection media" });
    };
    const tools = () => {
      if (!document.querySelector("[data-slot=dialog-content][data-open]"))
        dispatch({ type: "navigate", screen: "Collection tools" });
    };
    const sync = () => {
      if (!document.querySelector("[data-slot=dialog-content][data-open]"))
        dispatch({ type: "navigate", screen: "Sync" });
    };
    const backups = () => {
      if (!document.querySelector("[data-slot=dialog-content][data-open]"))
        dispatch({ type: "navigate", screen: "Backups" });
    };
    const settings = () => {
      if (!document.querySelector("[data-slot=dialog-content][data-open]"))
        dispatch({ type: "navigate", screen: "Settings" });
    };
    const statistics = () => {
      if (!document.querySelector("[data-slot=dialog-content][data-open]"))
        dispatch({ type: "navigate", screen: "Statistics" });
    };
    media.addEventListener("change", resize);
    window.addEventListener("orbit:filteredDeck", filteredDeck);
    window.addEventListener("orbit:newDeck", newDeck);
    window.addEventListener("orbit:noteTypes", noteTypes);
    window.addEventListener("orbit:fields", fields);
    window.addEventListener("orbit:savedSearches", savedSearches);
    window.addEventListener("orbit:collectionTools", tools);
    window.addEventListener("orbit:collectionMedia", collectionMedia);
    window.addEventListener("orbit:import", importFile);
    window.addEventListener("orbit:export", exportFile);
    window.addEventListener("orbit:sync", sync);
    window.addEventListener("orbit:backups", backups);
    window.addEventListener("orbit:statistics", statistics);
    window.addEventListener("orbit:settings", settings);
    window.addEventListener("orbit:addNote", add);
    window.addEventListener("orbit:study", study);
    return () => {
      media.removeEventListener("change", resize);
      window.removeEventListener("orbit:filteredDeck", filteredDeck);
      window.removeEventListener("orbit:newDeck", newDeck);
      window.removeEventListener("orbit:noteTypes", noteTypes);
      window.removeEventListener("orbit:fields", fields);
      window.removeEventListener("orbit:savedSearches", savedSearches);
      window.removeEventListener("orbit:collectionTools", tools);
      window.removeEventListener("orbit:collectionMedia", collectionMedia);
      window.removeEventListener("orbit:import", importFile);
      window.removeEventListener("orbit:export", exportFile);
      window.removeEventListener("orbit:sync", sync);
      window.removeEventListener("orbit:backups", backups);
      window.removeEventListener("orbit:statistics", statistics);
      window.removeEventListener("orbit:settings", settings);
      window.removeEventListener("orbit:addNote", add);
      window.removeEventListener("orbit:study", study);
    };
  }, []);
}
