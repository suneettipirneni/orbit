import { CatalogToolbar } from "@orbit/ui/components/catalog-toolbar";
import { CatalogFilter } from "@orbit/ui/components/catalog-filter";
import { SelectField } from "@orbit/ui/components/select-field";
import type { MediaFile, MediaKind } from "@orbit/contracts";
export type KindFilter = MediaKind | "All";
export type MediaSort = "name" | "recent" | "size";
interface MediaToolbarProps {
  /** Files included in the current scope. */
  files: MediaFile[];
  /** Search expression used to select matching records. */
  query: string;
  /** Discriminator used to interpret this media toolbar. */
  kind: KindFilter;
  /** Ordered entries to display. */
  list: boolean;
  /** Ordering applied to the result set. */
  sort: MediaSort;
  /** Updates the search text. */
  search: (q: string) => void;
  /** Narrows the results to matching items. */
  filter: (kind: KindFilter) => void;
  /** Switches between list and grid layouts. */
  view: (list: boolean) => void;
  /** Sets the sort order for media results. */
  order: (sort: MediaSort) => void;
}

export function MediaToolbar({
  files,
  query,
  kind,
  list,
  sort,
  search,
  filter,
  view,
  order,
}: MediaToolbarProps) {
  const kinds = ["All", "Image", "SVG", "Audio", "Video", "Other"] as const;
  return (
    <div className="grid gap-4">
      {files.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CatalogFilter
            label="File type"
            value={kind}
            onChange={filter}
            options={kinds.flatMap((value) => {
              const count =
                value === "All" ? files.length : files.filter((file) => file.kind === value).length;
              return count || value === kind ? [{ value, label: value, count }] : [];
            })}
          />
        </div>
      )}
      <CatalogToolbar
        className="media-toolbar mb-0! border-b-0! pb-0!"
        searchLabel="Search media"
        placeholder="Search media…"
        query={query}
        onSearch={search}
        list={list}
        onViewChange={view}
        filters={null}
        sort={
          <SelectField
            size="default"
            aria-label="Sort media"
            value={sort}
            onValueChange={(selectionValue) => order(selectionValue as MediaSort)}
            items={[
              { label: "Name A–Z", value: "name" },
              { label: "Recently modified", value: "recent" },
              { label: "Largest first", value: "size" },
            ]}
          />
        }
      />
    </div>
  );
}
