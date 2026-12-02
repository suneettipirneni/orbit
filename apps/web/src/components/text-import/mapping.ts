import type { ImportOptions, TextPreview } from "@orbit/contracts";

export function regularColumns(file: TextPreview, options: ImportOptions) {
  const special = [
    file.guidColumn,
    options.typeId ? 0 : file.typeColumn,
    options.deckId ? 0 : file.deckColumn,
    options.tagsColumn,
  ];
  return file.labels.map((_, i) => i + 1).filter((n) => !special.includes(n));
}

export function mapType(file: TextPreview, options: ImportOptions, typeId: number | null) {
  const type = file.types.find((t) => t.id === typeId);
  const columns = regularColumns(file, { ...options, typeId });
  return { typeId, fields: type?.fields.map((_, i) => columns[i] || 0) ?? [] };
}

export function reparseOptions(
  previous: TextPreview,
  next: TextPreview,
  options: ImportOptions,
): ImportOptions {
  const width = next.labels.length;
  const result: ImportOptions = {
    ...next.defaults,
    deckId: options.deckId ?? next.defaults.deckId,
    duplicates: options.duplicates,
    scope: options.scope,
    tags: options.tags,
    updatedTags: options.updatedTags,
    html: next.fixedHtml ? next.defaults.html : options.html,
  };
  if (options.tagsColumn !== previous.defaults.tagsColumn)
    result.tagsColumn = options.tagsColumn <= width ? options.tagsColumn : 0;
  if (options.typeId && options.typeId !== next.defaults.typeId)
    Object.assign(result, mapType(next, result, options.typeId));
  if (
    options.typeId === result.typeId &&
    options.fields.some((n, i) => n !== previous.defaults.fields[i])
  ) {
    result.fields = options.fields.map((n) => (n <= width ? n : 0));
  }
  return result;
}
