import type { KeyboardEvent } from "react";
import { ResultNavigation, resultNavigation, type Destination } from "./result-navigation";
import { useResultFocus } from "./use-result-focus";
import type { BrowserMode, BrowserResults } from "./use-card-search";

interface NavigationOptions {
  result?: BrowserResults;
  current?: number;
  mode: BrowserMode;
  wide: boolean;
  edge: "first" | "last" | undefined;
  disabled: boolean;
  showPosition: boolean;
  select: (id: number) => void;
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
  function handleKey(event: KeyboardEvent) {
    if (
      !event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      (event.key !== "ArrowUp" && event.key !== "ArrowDown") ||
      !(event.target instanceof HTMLElement) ||
      event.target.closest(
        "input,textarea,select,[contenteditable=true],[role=menu],[role=listbox]",
      ) ||
      !event.target.closest(".browser-table,.browser-paging,.inline-detail,.detail-drawer")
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
  }

  return {
    handleKey,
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
