import { ViewSwitch } from "@orbit/ui/components/view-switch";
import { BrowserViews } from "./browser-views";
import { WorkspacePath } from "../workspace/workspace-path";
import { SearchInput } from "./search-input";
import { SearchOptions } from "./search-options";
import { ManageTags } from "./tag-catalog/manage-tags";
import type { BrowserFilters } from "./filters/use-browser-filters";
import type { ReactNode } from "react";
import { Plus, Replace, Bookmark, Files, Layers2 } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { FilterBuilder } from "./filters/filter-builder";
import type { CardSearch } from "./use-card-search";
import type { DeckRow } from "@orbit/contracts";

interface Props {
  /** Decks included in this search bar. */
  decks: DeckRow[];
  /** Actions supplied by the active editor. */
  editorControls?: ReactNode;
  /** Starts replacement of the selected media file. */
  replace: () => void;
  /** Whether the current value is being replaced. */
  replacing: boolean;
  /** Whether a write is still in progress. */
  saving: boolean;
  /** Reloads the current view after a change. */
  refresh: () => void;
  /** Conditions applied to the visible results. */
  filters: BrowserFilters;
  /** Column definitions in display order. */
  columns: ReactNode;
  /** Search control for choosing cards to study. */
  studySearch: ReactNode;
  /** Query that opens the matching duplicates. */
  duplicateSearch: ReactNode;
  /** Search expression used to narrow the results. */
  search: CardSearch;
  /** Unsaved changes being edited. */
  draft: string;
  /** Total number of matching items. */
  total?: number;
  /** Updates the search text before submission. */
  onDraft: (value: string) => void;
  /** Applies the new search. */
  changeSearch: (next: CardSearch) => void;
  /** Handles the add event. */
  onAdd: () => void;
  /** Handles the saved searches event. */
  onSavedSearches: () => void;
  /** Whether the saved searches panel is visible. */
  searchesOpen: boolean;
}
export function SearchBar({
  decks,
  editorControls,
  replace,
  replacing,
  saving,
  refresh,
  filters,
  search,
  draft,
  total,
  onDraft,
  changeSearch,
  onAdd,
  onSavedSearches,
  searchesOpen,
  columns,
  studySearch,
  duplicateSearch,
}: Props) {
  const noun = search.mode === "cards" ? "card" : "note";
  function apply(next: Partial<CardSearch>) {
    changeSearch({ ...search, query: draft.trim(), page: 0, ...next });
  }
  return (
    <div className="browser-controls">
      <WorkspacePath
        title="Card browser"
        detail={
          <>
            <ViewSwitch
              label="Browse by"
              className="browser-scopes"
              value={search.mode}
              options={[
                {
                  value: "cards",
                  label: (
                    <>
                      <Layers2 className="size-3" /> Cards
                    </>
                  ),
                },
                {
                  value: "notes",
                  label: (
                    <>
                      <Files className="size-3" /> Notes
                    </>
                  ),
                },
              ]}
              onChange={(mode) => {
                if (mode !== search.mode) apply({ mode });
              }}
            />
            <span aria-live="polite" className="browser-count tabular-nums">
              {total === undefined
                ? "Local collection"
                : total.toLocaleString() + " matching " + noun + (total === 1 ? "" : "s")}
            </span>
          </>
        }
      >
        {editorControls}
        <Button
          variant="ghost"
          id="saved-searches-trigger"
          aria-label="Saved searches"
          title="Saved searches"
          className="saved-searches-trigger"
          size="sm"
          aria-expanded={searchesOpen}
          onClick={onSavedSearches}
        >
          <Bookmark />
          <span>Saved searches</span>
        </Button>
        <Button className="browser-add-note" title="Add note" onClick={onAdd}>
          <Plus />
          <span className="@max-[380px]/browser:sr-only">Add note</span>
        </Button>
      </WorkspacePath>
      <div className="browser-command-bar browser-query-bar" data-workspace-toolbar="">
        <div className="browser-heading">
          <SearchInput
            decks={decks}
            filters={filters}
            disabled={saving}
            mode={search.mode}
            query={search.query}
            draft={draft}
            onDraft={onDraft}
            onSearch={(query) => apply({ query })}
          />
        </div>
        <BrowserViews
          mode={search.mode}
          scope={search.scope}
          change={(scope) => apply({ scope })}
        />
        <div className="browser-switcher">
          <FilterBuilder filters={filters} scope={search.scope} />
          {columns}
          <SearchOptions disabled={saving}>
            <Button
              variant="ghost"
              type="button"
              className="replace-trigger"
              size="sm"
              id="open-replace"
              data-workspace-command=""
              aria-label="Find and replace"
              title="Find and replace"
              aria-expanded={replacing}
              disabled={saving}
              onClick={replace}
            >
              <Replace />
              <span>Replace</span>
            </Button>
            {duplicateSearch}
            <ManageTags disabled={saving} refresh={refresh} />
            {studySearch}
          </SearchOptions>
        </div>
      </div>
    </div>
  );
}
