import { CatalogToolbar } from "@orbit/ui/components/catalog-toolbar";
import { CatalogFilter } from "@orbit/ui/components/catalog-filter";
import { SelectField } from "@orbit/ui/components/select-field";
export type SortOrder = "name" | "notes";
interface LibraryToolbarProps {
  /** Card templates in note type order. */
  templates: boolean;
  /** Changes the active library tab. */
  tab: (v: boolean) => void;
  /** Search expression used to select matching records. */
  query: string;
  /** Updates the search text. */
  search: (v: string) => void;
  /** Ordering rule used to arrange the entries. */
  order: SortOrder;
  /** Changes the ordering of the result rows. */
  sort: (v: SortOrder) => void;
  /** Ordered entries to display. */
  list: boolean;
  /** Applies the new view. */
  changeView: (v: boolean) => void;
}

export function LibraryToolbar({
  templates,
  tab,
  query,
  search,
  order,
  sort,
  list,
  changeView,
}: LibraryToolbarProps) {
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
