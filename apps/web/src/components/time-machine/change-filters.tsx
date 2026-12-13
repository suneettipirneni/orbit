import { useState } from "react";
import { SearchInput } from "../card-browser/search-input";
import { FilterBuilder } from "../card-browser/filters/filter-builder";
import { useBrowserFilters } from "../card-browser/filters/use-browser-filters";

export function ChangeSearch({ query, submit }: { query: string; submit: (s: string) => void }) {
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
