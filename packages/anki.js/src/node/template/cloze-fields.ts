import { deckFold } from "../package/deck-collation.ts";
import { TemplateSyntaxError } from "./diagnostics.ts";
import { parseTemplate } from "./parser.ts";

/** Anki enables cloze editing for fields referenced by a cloze filter on the first front. */
export function clozeFieldOrdinals(front: string, names: string[]) {
  const referenced = new Set<string>();
  try {
    for (const token of parseTemplate(front)) {
      if (token.kind === "field" && token.filters.includes("cloze"))
        referenced.add(deckFold(token.name));
    }
  } catch (error) {
    if (!(error instanceof TemplateSyntaxError)) throw error;
  }
  return new Set(
    names.flatMap((name, ordinal) => (referenced.has(deckFold(name)) ? [ordinal] : [])),
  );
}
