import type { ModelRecord } from "./records.ts";

export function rowAppearance(model: ModelRecord, ordinal: number | undefined) {
  const template =
    ordinal === undefined
      ? undefined
      : model.templates[model.config.kind === "KIND_CLOZE" ? 0 : ordinal];
  const fontFamily = template?.config.browserFontName;
  const fontSize = template?.config.browserFontSize;
  const sortFieldRtl = model.fields[model.config.sortFieldIdx]?.config.rtl;
  if (!fontFamily && !fontSize && !sortFieldRtl) return {};
  return {
    appearance: {
      ...(fontFamily && { fontFamily }),
      ...(fontSize && { fontSize }),
      ...(sortFieldRtl && { sortFieldRtl }),
    },
  };
}
