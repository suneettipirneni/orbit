import { CatalogToolbar } from "@orbit/ui/components/catalog-toolbar";
import { CatalogFilter } from "@orbit/ui/components/catalog-filter";
import { SelectField } from "@orbit/ui/components/select-field";
import type { MediaFile, MediaKind } from "@orbit/contracts";
export type KindFilter = MediaKind | "All";
export type MediaSort = "name" | "recent" | "size";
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
}: {
  files: MediaFile[];
  query: string;
  kind: KindFilter;
  list: boolean;
  sort: MediaSort;
  search: (q: string) => void;
  filter: (kind: KindFilter) => void;
  view: (list: boolean) => void;
  order: (sort: MediaSort) => void;
}) {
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
