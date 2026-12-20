import type { CollectionField } from "@orbit/contracts/search";
import { useQuerySnapshot } from "@orbit/sync-client/react";
import { collection } from "./queries.ts";

// Cache the finite catalog per field, never the text the student types.
// Inactive catalogs are discarded when the collection changes.
export function useFilterValues(
  field: CollectionField | undefined,
  read: (field: CollectionField, signal: AbortSignal) => Promise<string[]>,
) {
  const { data, error } = useQuerySnapshot(
    field
      ? collection.queryOptions({
          key: ["browser", "filters", field],
          refreshWhenInactive: false,
          load: (signal) => read(field, signal),
        })
      : null,
  );
  return {
    data,
    error:
      error === undefined
        ? undefined
        : error instanceof Error
          ? error.message
          : "Could not load search suggestions.",
  };
}
