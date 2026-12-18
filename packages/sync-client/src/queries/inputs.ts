import type { RowBatch } from "./types.ts";

// A derived list may read only a few columns of another table. If every
// edit left those columns alone, the list is still correct. Inserts,
// deletes and incomplete projections always require a local read.
export type Input = string | { table: string; columns: readonly string[] };

export function inputName(input: Input) {
  return typeof input === "string" ? input : input.table;
}

export function changed(input: Input, tables: readonly string[], batch: RowBatch) {
  if (!tables.includes(inputName(input))) return false;
  if (typeof input === "string") return true;
  const changes = batch[input.table];
  return (
    !changes?.length ||
    changes.some(({ before, after }) => {
      if (!before || !after) return true;
      return input.columns.some(
        (key) =>
          !Object.hasOwn(before, key) ||
          !Object.hasOwn(after, key) ||
          Reflect.get(before, key) !== Reflect.get(after, key),
      );
    })
  );
}
