import { CatalogToolbar } from "@orbit/ui/components/catalog-toolbar";
import { CatalogFilter } from "@orbit/ui/components/catalog-filter";
import { SelectField } from "@orbit/ui/components/select-field";
export type SortOrder = "name" | "notes";
export function LibraryToolbar({
  templates,
  tab,
  query,
  search,
  order,
  sort,
  list,
  changeView,
}: {
  templates: boolean;
  tab: (v: boolean) => void;
  query: string;
  search: (v: string) => void;
  order: SortOrder;
  sort: (v: SortOrder) => void;
  list: boolean;
  changeView: (v: boolean) => void;
}) {
  return (
    <CatalogToolbar
      className="type-toolbar"
      searchClassName="type-search"
      searchLabel="Search note types or templates"
      placeholder={templates ? "Search templates…" : "Search note types…"}
      query={query}
      onSearch={search}
      list={list}
      onViewChange={changeView}
      filters={
        <CatalogFilter
          label="Browse by"
          value={templates ? "templates" : "types"}
          onChange={(value) => tab(value === "templates")}
          options={[
            { value: "types", label: "Note types" },
            { value: "templates", label: "Card templates" },
          ]}
        />
      }
      sort={
        <SelectField
          size="default"
          aria-label="Sort note types and templates"
          value={order}
          onValueChange={(selectionValue) => sort(selectionValue as SortOrder)}
          items={[
            { label: "A–Z", value: "name" },
            { label: "Most notes", value: "notes" },
          ]}
        />
      }
    />
  );
}
