import { useState } from "react";
import { SearchInput } from "../card-browser/search-input";
import { FilterBuilder } from "../card-browser/filters/filter-builder";
import { useBrowserFilters } from "../card-browser/filters/use-browser-filters";

interface ChangeSearchProps {
  /** Search expression used to select matching records. */
  query: string;
  /** Submits the current form values. */
  submit: (s: string) => void;
}

export function ChangeSearch({ query, submit }: ChangeSearchProps) {
  const [edit, setEdit] = useState<{ base: string; draft: string }>();
  const draft = edit?.base === query ? edit.draft : query;
  function apply(next: string) {
    setEdit(undefined);
    submit(next);
  }
  const filters = useBrowserFilters(draft.trim(), "all", apply, "change");
  return (
    <div className="tm-query">
      <div className="tm-search">
        <SearchInput
          filters={filters}
          mode="changes"
          disabled={false}
          query={query}
          draft={draft}
          onDraft={(draft) => setEdit({ base: query, draft })}
          onSearch={apply}
        />
      </div>
      <div className="tm-builder">
        <FilterBuilder history filters={filters} scope="all" />
      </div>
    </div>
  );
}
