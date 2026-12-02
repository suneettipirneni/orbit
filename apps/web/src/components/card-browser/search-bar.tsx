import { ViewSwitch } from "@orbit/ui/components/view-switch";
import { BrowserViews } from "./browser-views";
import { WorkspacePath } from "../workspace/workspace-path";
import { SearchInput } from "./search-input";
import { SearchOptions } from "./search-options";
import { ManageTags } from "./tag-catalog/manage-tags";
import type { BrowserFilters } from "./filters/use-browser-filters";
import { AppliedFilters } from "./filters/applied-filters";
import type { ReactNode } from "react";
import { Plus, Replace, Bookmark, Files, Layers2 } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { FilterBuilder } from "./filters/filter-builder";
import type { CardSearch } from "./use-card-search";

interface Props {
  editorControls?: ReactNode;
  replace: () => void;
  replacing: boolean;
  saving: boolean;
  refresh: () => void;
  filters: BrowserFilters;
  columns: ReactNode;
  studySearch: ReactNode;
  duplicateSearch: ReactNode;
  search: CardSearch;
  draft: string;
  total?: number;
  onDraft: (value: string) => void;
  changeSearch: (next: CardSearch) => void;
  onAdd: () => void;
  onSavedSearches: () => void;
  searchesOpen: boolean;
}
export function SearchBar({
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
          <span aria-live="polite" className="tabular-nums">
            {total === undefined
              ? "Local collection"
              : total.toLocaleString() + " matching " + noun + (total === 1 ? "" : "s")}
          </span>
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
        <Button className="browser-add-note" onClick={onAdd}>
          <Plus />
          Add note
        </Button>
      </WorkspacePath>
      <div className="browser-result-heading">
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
        <span className="text-caption text-muted-foreground">
          {search.query || search.scope !== "all" ? "Filtered collection" : "All collection items"}
        </span>
      </div>
      <div className="browser-command-bar browser-query-bar" data-workspace-toolbar="">
        <div className="browser-heading">
          <div className="browser-search-tools">
            <SearchInput
              disabled={saving}
              mode={search.mode}
              query={search.query}
              draft={draft}
              onDraft={onDraft}
              onSearch={(query) => apply({ query })}
            />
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
        <BrowserViews
          mode={search.mode}
          scope={search.scope}
          change={(scope) => apply({ scope })}
        />
        <div className="browser-switcher">
          <FilterBuilder filters={filters} scope={search.scope} />
          {columns}
        </div>
      </div>
      <AppliedFilters filters={filters} disabled={saving} />
    </div>
  );
}
