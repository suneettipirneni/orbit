export type SidebarTerm =
  | { kind: "deck" | "tag" | "note" | "search"; value: string }
  | { kind: "field"; note: string; value: string }
  | { kind: "template"; note: string; ordinal: number };
export interface SidebarSearch {
  /** Original query before applying the sidebar choice. */
  current: string;
  /** Individual condition in the search. */
  term: SidebarTerm;
  /** How to combine the new condition with the existing query. */
  join: "only" | "and" | "or" | "replace";
  /** Invert the selected condition. */
  negate: boolean;
}
export interface SidebarType {
  /** Name identifying this sidebar type. */
  name: string;
  /** Templates included in this sidebar type. */
  templates: string[];
  /** Note fields in schema order. */
  fields: string[];
}
export interface SidebarCommands {
  /** Request browser sidebar catalog. */
  browserSidebarCatalog: {
    input: Record<string, never>;
    output: { tags: string[]; types: SidebarType[] };
  };
  /** Request browser sidebar search. */
  browserSidebarSearch: { input: SidebarSearch; output: string };
}
export function validSidebarSearch(value: unknown): value is SidebarSearch {
  if (
    !value ||
    typeof value !== "object" ||
    !("current" in value) ||
    typeof value.current !== "string" ||
    !("negate" in value) ||
    typeof value.negate !== "boolean" ||
    !("join" in value) ||
    !["only", "or", "and", "replace"].some((join) => join === value.join) ||
    !("term" in value) ||
    !value.term ||
    typeof value.term !== "object"
  )
    return false;
  const term = value.term;
  if (!("kind" in term)) return false;
  if (term.kind === "template")
    return (
      "note" in term &&
      typeof term.note === "string" &&
      "ordinal" in term &&
      typeof term.ordinal === "number" &&
      Number.isSafeInteger(term.ordinal) &&
      term.ordinal >= 0 &&
      term.ordinal <= 65535
    );
  if (!("value" in term) || typeof term.value !== "string") return false;
  if (term.kind === "field") return "note" in term && typeof term.note === "string";
  return ["deck", "tag", "note", "search"].some((kind) => kind === term.kind);
}
