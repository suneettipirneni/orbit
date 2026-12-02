import type { ImportOptions } from "@orbit/contracts";

export function validImportToken(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{32}$/.test(value);
}

export function validImportOptions(value: unknown): value is ImportOptions {
  if (!value || typeof value !== "object") return false;
  const o = value as Partial<ImportOptions>;
  const id = (n: unknown) =>
    n === null || (typeof n === "number" && Number.isSafeInteger(n) && n > 0);
  const column = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  return (
    id(o.deckId) &&
    id(o.typeId) &&
    Array.isArray(o.fields) &&
    o.fields.every(column) &&
    column(o.tagsColumn) &&
    typeof o.html === "boolean" &&
    (o.duplicates === 0 || o.duplicates === 1 || o.duplicates === 2) &&
    (o.scope === 0 || o.scope === 1) &&
    typeof o.tags === "string" &&
    typeof o.updatedTags === "string"
  );
}
