import { useStudySets, type StudySetEntry } from "../study-sets/use-study-sets";
import { Skeleton } from "@orbit/ui/components/ui/skeleton";
import { useInspectorSelection } from "./use-note-fields";
import { startTransition, useOptimistic, type ReactNode } from "react";
import { AsyncContent } from "../../lib/async-content";
import { BrowserPanelCommands } from "./browser-panel-commands";
import { usePreviewFollow } from "./use-preview-follow";
import { CardDeckDrag } from "./card-deck-drag";
import { resolveModeSelection } from "./resolve-mode-selection";
import { usePreviewLocation } from "./use-preview-location";
import { BrowserToggleCommands } from "./browser-toggle-commands";
import { BrowserSources } from "./sources/browser-sources";
import { useBrowserFocus } from "./use-browser-focus";
import { useResultNavigation } from "./use-result-navigation";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { FindDuplicates } from "./find-duplicates";
import { scopedSearch } from "./filters/expression";
import { StudySearch } from "./study-search";
import { checkBrowserRow } from "./row-selection";
import { ResultMessage } from "@orbit/ui/components/result-message";
import { request } from "../../lib/api";
import { SelectionCommands } from "./selection-commands";
import { BrowserRowMenu } from "./browser-row-menu";
import { BatchSelection } from "./batch-selection";
import { ReplacePanel } from "./replace/replace-panel";
import { TypeChangePanel } from "./type-change/type-change-panel";
import { DeleteNotesPanel } from "./delete-notes-panel";
import { SchedulePanel } from "./scheduling/schedule-panel";
import { useBrowserFilters } from "./filters/use-browser-filters";
import type {
  ExportSelection,
  CardGridResults,
  NoteGridResults,
  CardSortColumn,
  CardSort,
  NoteEditorTarget,
  SavedSearch,
  DeckRow,
} from "@orbit/contracts";
import { SavedSearchPanel } from "../saved-searches/saved-search-panel";
import { NoteCardInformation } from "../card-info/note-card-information";
import { CardInformation } from "../card-info/card-information";
import { useCardBatch } from "./use-card-batch";
import { BatchToolbar } from "./batch-toolbar";
import { BatchTagPanel } from "./batch-tag-panel";
import { MoveDeckPanel } from "./move-deck-panel";
import { CardInspector } from "./card-inspector";
import { hasNoteMark, MarkButton } from "./note-mark";
import { NoteInspector } from "./note-inspector";
import { NoteTable } from "./note-table";
import { CardGrid } from "./grid/card-grid";
import { readSort, writeSort } from "./grid/sort-preferences";
import { useGridOptions, useNoteGridOptions } from "./grid/grid-options";
import { Button } from "@orbit/ui/button";
import { ResultPaging } from "./result-paging";
import { SearchBar } from "./search-bar";
import type { BrowserCache } from "./browser-cache";
import { useCardSearch, type CardSearch } from "./use-card-search";

interface Props {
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
function GridLoading({ mode }: { mode: "cards" | "notes" }) {
  return (
    <div role="status" aria-label={"Loading " + mode} className="min-h-0 overflow-hidden border-t">
      <Skeleton className="h-8 rounded-none" />
      {Array.from({ length: 12 }, (_, i) => (
        <div key={i} className="flex h-8 items-center gap-4 border-b px-3">
          <Skeleton className="size-3" />
          <Skeleton className={i % 2 ? "h-3 w-1/3" : "h-3 w-1/4"} />
          <Skeleton className="ml-auto h-3 w-1/5" />
          <Skeleton className="h-3 w-1/6" />
        </div>
      ))}
    </div>
  );
}

export function CardBrowser({
  cache,
  decks,
  sourceHost,
  initialQuery,
  initialSet,
  initialMode,
  savedSearches,
  searchesOpen,
  showSearches,
  cardInfo,
  showInfo,
  editing,
  inlineEditing,
  editorControls,
  wide,
  open,
  onOpenChange,
  desktop,
  revision,
  onAdd,
  onDeckBuilt,
  onExport,
  onChanged,
  flagLabels,
  onEdit,
}: Props) {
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
  if (cardInfo && search.mode === "notes" && selected !== undefined) {
    return (
      <NoteCardInformation
        key={selected}
        noteId={selected}
        desktop={desktop}
        revision={revision}
        onBack={() => showInfo(false)}
        onEdit={(cardId) => onEdit({ cardId })}
      />
    );
  }
  if (cardInfo && search.mode === "cards") {
    const local = result?.rows.findIndex((row) => row.id === selected) ?? -1;
    const position = result && local >= 0 ? result.page * result.pageSize + local : undefined;
    function step(direction: 1 | -1) {
      if (!result || local < 0) return;
      const adjacent = result.rows[local + direction];
      if (adjacent) dispatch({ type: "select", id: adjacent.id });
      else
        dispatch({
          type: "search",
          search: { ...search, page: Math.floor(((position ?? 0) + direction) / result.pageSize) },
          edge: direction === 1 ? "first" : "last",
        });
    }
    return (
      <CardInformation
        onBack={() => showInfo(false)}
        previewSearch={previewSearch}
        cardId={selected}
        revision={revision}
        desktop={desktop}
        position={position}
        total={result?.total}
        error={error}
        onStep={step}
        onEdit={(id) => onEdit({ cardId: id })}
      />
    );
  }
  const inspector = {
    navigation: nav,
    previewCommand: !batch.ids.size,
    focusCommands: focus.commands,
    returnFocus: focus.returnFocus,
    wide,
    open,
    onOpenChange,
    revision,
    mark: entry && (
      <MarkButton
        marked={hasNoteMark(entry.tags)}
        command={!batch.ids.size || !wide}
        busy={batch.saving}
        change={() =>
          void batch.mark(
            "notes",
            !hasNoteMark(entry.tags),
            "noteId" in entry ? entry.noteId : entry.id,
          )
        }
      />
    ),
  };
  return (
    <CardDeckDrag batch={batch} disabled={!!(editing || batch.panel)}>
      <div className="browser-workspace" data-workspace-events={focus.commands}>
        <BrowserPanelCommands batch={batch} disabled={!!(editing || searchesOpen)} />
        <BrowserToggleCommands batch={batch} current={entry?.id} disabled={browserBlocked} />
        <BrowserSources
          sets={sets}
          refresh={onChanged}
          host={sourceHost}
          decks={decks}
          saved={savedSearches}
          labels={flagLabels}
          cache={cache}
          current={scopedSearch(sets.draft.trim(), search.scope)}
          mode={search.mode}
          disabled={!!(editing || batch.saving || batch.panel)}
          apply={(query) => {
            sets.cancelPending();
            changeSearch({ ...search, page: 0, query, scope: "all" });
          }}
        />
        {/* A pending mode conversion still displays the old IDs. Don't let
            a follow-up command act on a card when the user asked for notes. */}
        <div
          className="workspace-body"
          inert={switchingMode}
          aria-busy={switchingMode || undefined}
        >
          <div hidden>
            {batch.ids.size === 1 && (
              <Button
                data-workspace-command="browser-card-info"
                disabled={browserBlocked}
                onClick={() => openCardInfo([...batch.ids][0])}
              >
                Selected card info
              </Button>
            )}
            <Button
              id="browser-toggle-mode"
              data-workspace-command=""
              disabled={batch.saving || !!batch.panel || editing || searchesOpen}
              onClick={() =>
                changeSearch({
                  ...search,
                  page: 0,
                  mode: search.mode === "cards" ? "notes" : "cards",
                })
              }
            >
              Switch Cards / Notes
            </Button>
            <Button
              id="select-search-matches"
              data-workspace-command=""
              disabled={
                !result?.total || batch.saving || !!batch.panel || !!editing || searchesOpen
              }
              onClick={() => selectAllMatches()}
            >
              Select all search results
            </Button>
            <Button
              id="browser-invert-selection"
              data-workspace-command=""
              disabled={
                !result?.total || batch.saving || !!batch.panel || !!editing || searchesOpen
              }
              onClick={() => selectAllMatches(true)}
            >
              Invert browser selection
            </Button>
          </div>
          <div
            className="content browser-content"
            data-study-set={sets.active ? "" : undefined}
            onKeyDown={(event) => {
              if (
                (event.metaKey || event.ctrlKey) &&
                !event.shiftKey &&
                ((!event.altKey && event.code === "KeyA") ||
                  (event.altKey && event.code === "KeyS")) &&
                event.target instanceof HTMLElement &&
                event.target.closest(".browser-table") &&
                !event.target.closest(
                  "input, textarea, [contenteditable=true], [role=dialog], [role=menu]",
                )
              ) {
                event.preventDefault();
                if (!event.repeat) selectAllMatches(event.altKey);
              }
            }}
          >
            <SearchBar
              decks={decks}
              editorControls={editorControls}
              refresh={onChanged}
              duplicateSearch={
                <FindDuplicates
                  disabled={batch.saving}
                  query={scopedSearch(draft, search.scope)}
                  refresh={onChanged}
                  browse={(query) =>
                    changeSearch({ ...search, query, scope: "all", page: 0, mode: "notes" })
                  }
                />
              }
              studySearch={
                <StudySearch
                  setTitle={sets.title}
                  draft={draft}
                  scope={search.scope}
                  searches={savedSearches}
                  disabled={batch.saving}
                  refresh={onChanged}
                  built={onDeckBuilt}
                />
              }
              replace={() => {
                if (searchesOpen) showSearches(false);
                batch.dispatch({ type: "open", panel: "replace" });
              }}
              replacing={batch.panel === "replace"}
              saving={batch.saving}
              filters={filters}
              columns={search.mode === "cards" ? options.menu : noteOptions.menu}
              searchesOpen={searchesOpen}
              onSavedSearches={() => showSearches(!searchesOpen)}
              search={{ ...search, query: sets.query }}
              draft={sets.draft}
              total={result?.total}
              onDraft={(value) => dispatch({ type: "draft", value: sets.wrap(value) })}
              changeSearch={(next) => changeSearch({ ...next, query: sets.wrap(next.query) })}
              onAdd={onAdd}
            />
            {sets.panel}
            {error || previewError ? (
              <Alert variant="destructive">
                <AlertDescription>{error || previewError}</AlertDescription>
              </Alert>
            ) : (
              <AsyncContent
                key={pendingSearchKey}
                source={firstPage}
                fallback={<GridLoading mode={search.mode} />}
              >
                {(first) => {
                  const page = result ?? first;
                  return page.total === 0 ? (
                    <ResultMessage
                      action={
                        (search.query || search.scope !== "all") && (
                          <Button
                            variant="secondary"
                            onClick={() =>
                              changeSearch({ ...search, query: "", scope: "all", page: 0 })
                            }
                          >
                            Reset filters
                          </Button>
                        )
                      }
                    >
                      {search.query || search.scope !== "all"
                        ? "No " + search.mode + " match this search."
                        : "This collection has no " + search.mode + "."}
                    </ResultMessage>
                  ) : (
                    <BrowserRowMenu
                      batch={batch}
                      mode={search.mode}
                      labels={flagLabels}
                      preview={desktop ? previewSearch : undefined}
                      edit={onEdit}
                      exportSelection={exportSelection}
                      showCardInfo={openCardInfo}
                      focusRow={(id) => {
                        if (searchesOpen) showSearches(false);
                        dispatch({ type: "select", id });
                      }}
                    >
                      {search.mode === "cards" ? (
                        <CardGrid
                          extend={(direction) => void extend(direction)}
                          filterBy={filters.add}
                          result={page as CardGridResults}
                          options={options}
                          sort={search.sort}
                          sortBy={sortBy}
                          selected={selectedId}
                          checked={batch.ids}
                          disabled={batch.saving}
                          check={check}
                          checkRow={checkRow}
                          select={select}
                          wide={wide}
                          flagLabels={flagLabels}
                        />
                      ) : (
                        <NoteTable
                          extend={(direction) => void extend(direction)}
                          checked={batch.ids}
                          check={check}
                          checkRow={checkRow}
                          disabled={batch.saving}
                          options={noteOptions}
                          sort={search.sort}
                          sortBy={sortBy}
                          result={page as NoteGridResults}
                          selected={selectedId}
                          wide={wide}
                          select={select}
                        />
                      )}
                    </BrowserRowMenu>
                  );
                }}
              </AsyncContent>
            )}
            {!searchesOpen && (
              <BatchToolbar
                setActions={sets.selection}
                current={entry?.id}
                onExport={exportSelection}
                revision={revision}
                previewSearch={desktop ? previewSearch : undefined}
                batch={batch}
                mode={search.mode}
                selection={
                  <BatchSelection
                    revision={revision}
                    batch={batch}
                    result={result}
                    mode={search.mode}
                    selectAll={selectAllMatches}
                    commands={
                      <SelectionCommands
                        busy={batch.saving}
                        selectNotes={selectNotes}
                        invert={() => selectAllMatches(true)}
                      />
                    }
                  />
                }
                labels={flagLabels}
              />
            )}
            {result && !error && result.total > 0 && (
              <ResultPaging
                view={
                  search.mode === "cards"
                    ? { reading: options.reading, change: options.changeReading }
                    : undefined
                }
                result={result}
                navigation={!showInInspector && nav}
                extension={extension}
                error={extensionError}
                retry={retryExtension}
              />
            )}
          </div>
          {searchesOpen && !inlineEditing && (wide || !editing) && (
            <SavedSearchPanel
              saved={savedSearches}
              current={{ query: draft.trim(), scope: search.scope }}
              wide={wide}
              close={() => showSearches(false)}
              changed={onChanged}
              run={(query) => changeSearch({ ...search, query, scope: "all", page: 0 })}
            />
          )}
          {!searchesOpen && batch.panel === "replace" && (
            <ReplacePanel batch={batch} wide={wide} mode={search.mode} />
          )}
          {!searchesOpen && batch.panel === "type" && (
            <TypeChangePanel batch={batch} mode={search.mode} wide={wide} />
          )}
          {!searchesOpen && batch.panel === "delete" && (
            <DeleteNotesPanel mode={search.mode} batch={batch} revision={revision} wide={wide} />
          )}
          {!searchesOpen && batch.panel === "schedule" && (
            <SchedulePanel batch={batch} wide={wide} revision={revision} />
          )}
          {!searchesOpen && batch.panel === "tags" && (
            <BatchTagPanel
              browserMode={search.mode}
              batch={batch}
              wide={wide}
              revision={revision}
            />
          )}
          {!searchesOpen && batch.panel === "move" && (
            <MoveDeckPanel batch={batch} wide={wide} revision={revision} />
          )}
          {!searchesOpen &&
            !batch.panel &&
            entry &&
            !inlineEditing &&
            (wide || !editing) &&
            ("title" in entry ? (
              <NoteInspector
                prepared={inspectorSelection.read?.note}
                previewSearch={previewSearch}
                note={entry}
                onInfo={() => openCardInfo(entry.id)}
                desktop={desktop}
                {...inspector}
                onCopy={() => onEdit({ copy: { noteId: entry.id } })}
                onEdit={() => onEdit({ noteId: entry.id })}
                onShowCards={(query) =>
                  changeSearch({ mode: "cards", scope: "all", query, page: 0 })
                }
              />
            ) : (
              <CardInspector
                initialPreview={
                  !inspectorSelection.read && firstInspector?.id === entry.id
                    ? firstInspector.preview
                    : undefined
                }
                prepared={
                  inspectorSelection.read?.card ??
                  (firstInspector?.id === entry.id ? firstInspector.card : undefined)
                }
                previewSearch={previewSearch}
                onInfo={() => openCardInfo(entry.id)}
                card={entry}
                flagLabels={flagLabels}
                desktop={desktop}
                {...inspector}
                onCopy={() => onEdit({ copy: { cardId: entry.id } })}
                onEdit={() => onEdit({ cardId: entry.id })}
              />
            ))}
        </div>
      </div>
    </CardDeckDrag>
  );
}
