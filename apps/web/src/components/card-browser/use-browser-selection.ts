import { startTransition } from "react";
import { useBrowserFocus } from "./use-browser-focus";
import { useResultNavigation } from "./use-result-navigation";
import { checkBrowserRow } from "./row-selection";
import { request } from "../../lib/api";

import type { CardBrowserProps, BrowserResults } from "./use-browser-results";
export function useBrowserSelection(
  {
    searchesOpen,
    showSearches,
    revision,
    onOpenChange,
    wide,
    inlineEditing,
    onEdit,
    showInfo,
    open,
    editing,
    cardInfo,
  }: CardBrowserProps,
  {
    search,
    batch,
    result,
    entry,
    dispatch,
    inspectorSelection,
    switchingMode,
    selected,
    edge,
  }: BrowserResults,
) {
  function check(ids: number[], checked: boolean, anchor?: number) {
    if (searchesOpen) showSearches(false);
    batch.dispatch({ type: "check", ids, checked, anchor });
  }
  function checkRow(index: number, extend: boolean) {
    if (!result || batch.saving) return;
    if (searchesOpen) showSearches(false);
    void checkBrowserRow(batch, search, result.rows, index, extend);
  }
  function selectAllMatches(invert = false) {
    if (!result || batch.saving) return;
    const { mode, query, scope } = search;
    void batch.selectMatches({ mode, query, scope }, revision, invert);
  }
  async function selectNotes() {
    if (!batch.ids.size) return;
    return batch.select(async (signal) => {
      const scope = await request(
        "browserSelection",
        search.mode === "notes" ? { noteIds: [...batch.ids] } : { cardIds: [...batch.ids] },
        signal,
      );
      const query = "nid:" + scope.noteIds.join(",");
      dispatch({ type: "search", search: { ...search, scope: "all", query, page: 0 } });
      batch.dispatch({
        type: "matches",
        ids: search.mode === "cards" ? scope.cardIds : scope.noteIds,
        revision,
      });
      onOpenChange(wide);
    });
  }
  function select(id: number) {
    if (searchesOpen) showSearches(false);
    if (batch.saving) return;
    if (batch.panel) batch.dispatch({ type: "close" });
    if (inlineEditing) {
      onEdit(search.mode === "cards" ? { cardId: id } : { noteId: id }, () =>
        dispatch({ type: "select", id }),
      );
      return;
    }
    startTransition(() => {
      inspectorSelection.select(id);
      dispatch({ type: "select", id });
      onOpenChange(true);
    });
  }
  function openCardInfo(id: number) {
    dispatch({ type: "select", id });
    showInfo(true);
  }
  const selectedId = open && !searchesOpen && !batch.panel ? entry?.id : undefined;
  const showInInspector = selectedId !== undefined;
  const browserBlocked = !!(
    switchingMode ||
    editing ||
    cardInfo ||
    batch.saving ||
    searchesOpen ||
    batch.panel
  );
  const focus = useBrowserFocus({
    mode: search.mode,
    result,
    selected: entry?.id ?? selected,
    blocked: browserBlocked || !!edge,
    closeInspector: () => onOpenChange(false),
    edit: onEdit,
  });
  const { controls: nav } = useResultNavigation({
    result,
    current: selectedId ?? selected,
    mode: search.mode,
    wide,
    edge,
    disabled: browserBlocked,
    showPosition: showInInspector,
    select,
    openPage(page, edge) {
      dispatch({ type: "navigate", page, edge });
      onOpenChange(true);
    },
  });

  return {
    check,
    checkRow,
    selectAllMatches,
    selectNotes,
    select,
    openCardInfo,
    selectedId,
    showInInspector,
    browserBlocked,
    focus,
    nav,
  };
}
export type BrowserSelectionControls = ReturnType<typeof useBrowserSelection>;

export interface BrowserViewProps {
  /** Matching entries returned by the query. */
  results: BrowserResults;
  /** Items included in the current selection. */
  selection: BrowserSelectionControls;
  /** Settings that control this operation. */
  options: CardBrowserProps;
}
