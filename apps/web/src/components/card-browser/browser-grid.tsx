import { Skeleton } from "@orbit/ui/components/ui/skeleton";
import { AsyncContent } from "../../lib/async-content";
import { ResultMessage } from "@orbit/ui/components/result-message";
import { BrowserRowMenu } from "./browser-row-menu";
import type { CardGridResults, NoteGridResults } from "@orbit/contracts";
import { NoteTable } from "./note-table";
import { CardGrid } from "./grid/card-grid";
import { Button } from "@orbit/ui/button";

import type { CardBrowserProps, BrowserResults } from "./use-browser-results";
import type { BrowserSelectionControls } from "./use-browser-selection";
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

export function BrowserGrid({
  results,
  selection,
  options: props,
}: {
  results: BrowserResults;
  selection: BrowserSelectionControls;
  options: CardBrowserProps;
}) {
  const { wide, flagLabels, desktop, onEdit, searchesOpen, showSearches } = props;
  const {
    search,
    result,
    batch,
    dispatch,
    firstPage,
    pendingSearchKey,
    changeSearch,
    previewSearch,
    exportSelection,
    options,
    noteOptions,
    extend,
    filters,
    sortBy,
  } = results;
  const { check, checkRow, select, openCardInfo, selectedId } = selection;
  return (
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
                  onClick={() => changeSearch({ ...search, query: "", scope: "all", page: 0 })}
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
  );
}
