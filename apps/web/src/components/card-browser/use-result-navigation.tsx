import { useEventListener } from "@orbit/ui/hooks/use-event-listener";

import {
  destinations,
  ResultNavigation,
  resultNavigation,
  type Destination,
} from "./result-navigation";
import { useResultFocus } from "./use-result-focus";
import type { BrowserMode, BrowserResults } from "./use-card-search";

interface NavigationOptions {
  /** Result returned for the current navigation options. */
  result?: BrowserResults;
  /** Value in effect when this snapshot was taken. */
  current?: number;
  /** Determines how to interpret the current input. */
  mode: BrowserMode;
  /** Use the layout with room for adjacent panes. */
  wide: boolean;
  /** Boundary to focus after loading a page. */
  edge: "first" | "last" | undefined;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Show position in the navigation options. */
  showPosition: boolean;
  /** Reports the chosen item to the owner. */
  select: (id: number) => void;
  /** Opens the page view. */
  openPage: (page: number, edge: "first" | "last") => void;
}
export function useResultNavigation({
  result,
  current,
  mode,
  wide,
  edge,
  disabled,
  showPosition,
  select,
  openPage,
}: NavigationOptions) {
  const focusAfterGo = useResultFocus(mode, current, edge, wide);
  const navigation = result && resultNavigation(result, current);
  function go(destination: Destination, from?: number) {
    if (!result || !navigation || disabled || edge) return;
    const target = (from === undefined ? navigation : resultNavigation(result, from)).target(
      destination,
    );
    if (target < 0 || target >= result.total) return;
    focusAfterGo();
    const page = Math.floor(target / result.pageSize);
    const loadedIndex = target - result.page * result.pageSize;
    if (loadedIndex >= 0 && loadedIndex < result.rows.length) select(result.rows[loadedIndex].id);
    else openPage(page, destination === "previous" || destination === "last" ? "last" : "first");
  }
  // A View Transition snapshot can temporarily suppress React DOM events.
  // Keep result shortcuts and native Go commands available during the reveal.
  useEventListener(
    "window",
    "keydown",
    (event: KeyboardEvent) => {
      if (
        disabled ||
        !result ||
        edge ||
        !event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.defaultPrevented ||
        event.isComposing ||
        (event.key !== "ArrowUp" && event.key !== "ArrowDown") ||
        !(event.target instanceof HTMLElement) ||
        event.target.closest(
          "input,textarea,select,[contenteditable=true],[role=menu],[role=listbox]",
        ) ||
        !event.target.closest(
          ".browser-table,.browser-paging,.browser-workspace .inline-detail,.detail-drawer:has([aria-label='Navigate results'])",
        )
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      const row = event.target.closest<HTMLElement>("[data-browser-row]");
      go(
        event.key === "ArrowUp"
          ? event.shiftKey
            ? "first"
            : "previous"
          : event.shiftKey
            ? "last"
            : "next",
        row ? Number(row.dataset.browserRow) : undefined,
      );
    },
    { capture: true },
  );
  useEventListener("window", "orbit:workspace-command", (event: Event) => {
    const name = (event as CustomEvent<string>).detail;
    const destination = destinations.find(([key]) => name === "browser-go-" + key);
    if (destination) go(destination[0]);
  });

  return {
    controls: navigation && (
      <ResultNavigation
        navigation={navigation}
        go={go}
        disabled={disabled || !!edge}
        showPosition={showPosition}
      />
    ),
  };
}
