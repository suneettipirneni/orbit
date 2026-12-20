import { useEffect, useEffectEvent, type Dispatch } from "react";
import type { NavigationAction } from "./navigation";

export function useBrowserNavigation(dispatchAction: Dispatch<NavigationAction>) {
  const dispatch = useEffectEvent(dispatchAction);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    let waiting: MutationObserver | undefined;
    function browse(event: Event) {
      const query =
        event instanceof CustomEvent && typeof event.detail === "string" ? event.detail : undefined;
      const modal = () => document.querySelector("[data-slot=dialog-content][data-open]");
      if (!query && modal()) return;
      waiting?.disconnect();
      function open() {
        if (modal()) return;
        waiting?.disconnect();
        dispatch({ type: "navigate", screen: "Card browser", cardQuery: query });
      }
      // A study window can send a query while an editor or export dialog is open.
      if (modal()) {
        waiting = new MutationObserver(open);
        waiting.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["open"],
        });
      } else open();
    }
    window.addEventListener("orbit:browse", browse, { signal });
    return () => {
      controller.abort();
      waiting?.disconnect();
    };
  }, []);
}
