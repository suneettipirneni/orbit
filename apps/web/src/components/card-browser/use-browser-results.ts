import { useStudySets, type StudySetEntry } from "../study-sets/use-study-sets";
import { useInspectorSelection } from "./use-note-fields";
import { useOptimistic, type ReactNode } from "react";
import { usePreviewFollow } from "./use-preview-follow";
import { resolveModeSelection } from "./resolve-mode-selection";
import { usePreviewLocation } from "./use-preview-location";
import { useBrowserFilters } from "./filters/use-browser-filters";
import type {
  ExportSelection,
  CardSortColumn,
  CardSort,
  NoteEditorTarget,
  SavedSearch,
  DeckRow,
} from "@orbit/contracts";
import { useCardBatch } from "./use-card-batch";
import { readSort, writeSort } from "./grid/sort-preferences";
import { useGridOptions, useNoteGridOptions } from "./grid/grid-options";
import type { BrowserCache } from "./browser-cache";
import { useCardSearch, type CardSearch } from "./use-card-search";

export interface CardBrowserProps {
  cache: BrowserCache;
  decks: DeckRow[];
  sourceHost: HTMLElement | null;
  initialMode?: "cards" | "notes";
  initialQuery?: string;
  initialSet?: StudySetEntry;
  savedSearches: SavedSearch[];
  searchesOpen: boolean;
  showSearches: (open: boolean) => void;
  cardInfo: boolean;
  showInfo: (open: boolean) => void;
  editing: boolean;
  inlineEditing?: boolean;
  editorControls?: ReactNode;
  wide: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  desktop: boolean;
  revision: number;
  onAdd: () => void;
  onDeckBuilt: (id: number) => void;
  onExport?: (selection: ExportSelection) => void;
  flagLabels: Record<string, string>;
  onChanged: () => void;
  onEdit: (target: NoteEditorTarget, selected?: () => void) => void;
}

// Mode changes resolve checked IDs and the active row together. Keep the
// previous page visible until the converted selection is ready to commit.
export function useBrowserResults({
  cache,
  initialMode,
  initialQuery,
  initialSet,
  desktop,
  onChanged,
  revision,
  onExport,
  wide,
  searchesOpen,
  showSearches,
  onOpenChange,
}: CardBrowserProps) {
  const options = useGridOptions();
  const noteOptions = useNoteGridOptions();
  const [
    { search, draft, result, selected, edge, error, extension, extensionError },
    dispatch,
    extend,
    retryExtension,
    firstPage,
    firstInspector,
    pendingSearchKey,
  ] = useCardSearch(cache, initialQuery ?? "", initialMode, {
    cardAnswer: options.reading || options.columns.some((column) => column.key === "answer"),
    cardRetrievability: options.columns.some(({ key }) => key === "retrievability"),
    noteFaces: noteOptions.columns.some(({ key }) => key === "question" || key === "answer"),
    noteRetrievability: noteOptions.columns.some(({ key }) => key === "retrievability"),
  });
  const [destination, selectMode] = useOptimistic(search.mode);
  const switchingMode = destination !== search.mode;
  const previewSearch = {
    query: search.query,
    scope: search.scope,
    sort: search.sort,
    mode: search.mode,
  };
  const batch = useCardBatch(onChanged, search.mode, revision);
  const exportSelection = onExport && (() => onExport({ mode: search.mode, ids: [...batch.ids] }));
  const entry =
    result?.rows.find((row) => row.id === selected) ?? (wide ? result?.rows[0] : undefined);
  const inspectorSelection = useInspectorSelection(search, revision, entry?.id);
  const followError = usePreviewFollow(desktop, entry?.id, previewSearch);
  const locationError = usePreviewLocation(desktop, search, result?.pageSize ?? 50, (id, page) => {
    dispatch({ type: "preview", id, page });
  });
  const previewError = followError || locationError;
  function changeSearch(next: CardSearch, retainPosition = false) {
    if (batch.saving) return;
    if (searchesOpen) showSearches(false);
    const changedResults =
      next.query !== search.query || next.mode !== search.mode || next.scope !== search.scope;
    if (next.mode !== search.mode && next.query === search.query && next.scope === search.scope) {
      return batch.select(async (signal) => {
        selectMode(next.mode);
        const resolved = await resolveModeSelection(
          search.mode,
          { ...next, sort: readSort(next.mode) },
          [...batch.ids],
          entry?.id,
          result?.pageSize ?? 50,
          signal,
        );
        dispatch({ type: "search", search: resolved.search, selectedId: resolved.selectedId });
        batch.dispatch({ type: "matches", ids: resolved.ids, revision, emptyMessage: "" });
        onOpenChange(wide);
      });
    }
    if (changedResults) batch.dispatch({ type: "clear" });
    dispatch({
      type: "search",
      search: next.mode === search.mode ? next : { ...next, sort: readSort(next.mode) },
      locate:
        retainPosition && entry ? { id: entry.id, pageSize: result?.pageSize ?? 50 } : undefined,
    });
    if (changedResults) onOpenChange(wide);
  }
  function sortBy(column: CardSortColumn) {
    const sort: CardSort = {
      column,
      direction: search.sort?.column === column && search.sort.direction === "asc" ? "desc" : "asc",
    };
    if (batch.saving) return;
    writeSort(search.mode, sort);
    changeSearch({ ...search, page: 0, sort }, true);
  }
  const sets = useStudySets(search, draft, batch, changeSearch, desktop, initialSet);
  const filters = useBrowserFilters(sets.draft.trim(), search.scope, (query, scope) => {
    if (!batch.saving) changeSearch({ ...search, page: 0, query: sets.wrap(query), scope });
  });

  return {
    options,
    noteOptions,
    search,
    draft,
    result,
    selected,
    edge,
    error,
    extension,
    extensionError,
    dispatch,
    extend,
    retryExtension,
    firstPage,
    firstInspector,
    pendingSearchKey,
    switchingMode,
    previewSearch,
    batch,
    exportSelection,
    entry,
    inspectorSelection,
    previewError,
    changeSearch,
    sortBy,
    sets,
    filters,
  };
}
export type BrowserResults = ReturnType<typeof useBrowserResults>;
