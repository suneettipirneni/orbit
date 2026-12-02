export type SidebarTerm =
  | { kind: "deck" | "tag" | "note" | "search"; value: string }
  | { kind: "field"; note: string; value: string }
  | { kind: "template"; note: string; ordinal: number };
export interface SidebarSearch {
  current: string;
  term: SidebarTerm;
  join: "only" | "and" | "or" | "replace";
  negate: boolean;
}
export interface SidebarType {
  name: string;
  templates: string[];
  fields: string[];
}
export interface SidebarCommands {
  browserSidebarCatalog: {
    input: Record<string, never>;
    output: { tags: string[]; types: SidebarType[] };
  };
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
