import { useLayoutEffect } from "react";
import { BrowserPanelCommands } from "./browser-panel-commands";
import { CardDeckDrag } from "./card-deck-drag";
import { BrowserToggleCommands } from "./browser-toggle-commands";
import { BrowserSources } from "./sources/browser-sources";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { FindDuplicates } from "./find-duplicates";
import { scopedSearch } from "./filters/expression";
import { StudySearch } from "./study-search";
import { SelectionCommands } from "./selection-commands";
import { BatchSelection } from "./batch-selection";
import { ReplacePanel } from "./replace/replace-panel";
import { TypeChangePanel } from "./type-change/type-change-panel";
import { DeleteNotesPanel } from "./delete-notes-panel";
import { SchedulePanel } from "./scheduling/schedule-panel";
import { SavedSearchPanel } from "../saved-searches/saved-search-panel";
import { NoteCardInformation } from "../card-info/note-card-information";
import { CardInformation } from "../card-info/card-information";
import { BatchToolbar } from "./batch-toolbar";
import { BatchTagPanel } from "./batch-tag-panel";
import { MoveDeckPanel } from "./move-deck-panel";
import { CardInspector } from "./card-inspector";
import { hasNoteMark, MarkButton } from "./note-mark";
import { NoteInspector } from "./note-inspector";
import { ResultPaging } from "./result-paging";
import { SearchBar } from "./search-bar";

import { useBrowserResults, type CardBrowserProps } from "./use-browser-results";
import { useBrowserSelection } from "./use-browser-selection";
import { BrowserGrid } from "./browser-grid";
import { BrowserCommands } from "./browser-commands";
export function CardBrowser(props: CardBrowserProps) {
  const {
    cache,
    decks,
    sourceHost,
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
    onChanged,
    flagLabels,
    onEdit,
  } = props;
  const results = useBrowserResults(props);
  const selection = useBrowserSelection(props, results);
  const {
    options,
    noteOptions,
    search,
    draft,
    result,
    selected,
    error,
    extension,
    extensionError,
    dispatch,
    retryExtension,
    firstInspector,
    switchingMode,
    previewSearch,
    batch,
    exportSelection,
    entry,
    inspectorSelection,
    previewError,
    changeSearch,
    sets,
    filters,
  } = results;
  const {
    selectAllMatches,
    selectNotes,
    openCardInfo,
    showInInspector,
    browserBlocked,
    focus,
    nav,
  } = selection;
  const discard = props.discard;
  const incomplete =
    !props.active &&
    (!result ||
      !firstInspector ||
      (sourceHost && !cache.sidebarSnapshot()) ||
      firstInspector.card.source.status !== "fulfilled" ||
      !firstInspector.card.source.value.data);
  const changed = !!(
    incomplete ||
    error ||
    previewError ||
    extension ||
    extensionError ||
    selected !== undefined ||
    search.query ||
    draft ||
    search.mode !== "cards" ||
    search.scope !== "all" ||
    search.page ||
    batch.panel ||
    batch.ids.size ||
    batch.saving ||
    (result && result.rows.length > result.pageSize) ||
    options.columns.some((c) => c.key === "retrievability")
  );
  useLayoutEffect(() => {
    if (changed) discard?.();
  }, [changed, discard]);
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
          <BrowserCommands options={props} results={results} selection={selection} />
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
              <BrowserGrid options={props} results={results} selection={selection} />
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
                visitId={props.active ? props.visitId : undefined}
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
