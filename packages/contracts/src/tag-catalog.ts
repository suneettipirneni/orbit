export type TagCatalogAction =
  | { kind: "clear" }
  | { kind: "move"; names: string[]; parent: string }
  | { kind: "remove"; name: string }
  | { kind: "rename"; name: string; newName: string };

export function validTagCatalogAction(value: unknown): value is TagCatalogAction {
  if (!value || typeof value !== "object" || !("kind" in value)) return false;
  if (value.kind === "clear") return true;
  if (value.kind === "move")
    return (
      "names" in value &&
      Array.isArray(value.names) &&
      value.names.length > 0 &&
      value.names.every(validTag) &&
      "parent" in value &&
      (value.parent === "" || validTag(value.parent))
    );
  if (!("name" in value) || !validTag(value.name)) return false;
  return (
    value.kind === "remove" ||
    (value.kind === "rename" && "newName" in value && validTag(value.newName))
  );
}

// Pass only independent branches that Anki will actually reparent. The core's
// multi-tag matcher expects every supplied prefix to have a destination.
export function movableTagBranches(names: readonly string[], parent: string): string[] {
  const selected = new Set(names);
  if (selected.has(parent) || [...selected].some((name) => parent.startsWith(name + "::")))
    return [];
  return [...selected].filter((name) => {
    let separator = name.indexOf("::");
    while (separator >= 0) {
      if (selected.has(name.slice(0, separator))) return false;
      separator = name.indexOf("::", separator + 2);
    }
    const currentParent = name.slice(0, Math.max(0, name.lastIndexOf("::")));
    if (currentParent === parent) return false;
    // Match Anki's same-root prefix check, including siblings
    // such as A::b and A::bee.
    return !(parent.startsWith(name) && name.split("::")[0] === parent.split("::")[0]);
  });
}

function validTag(name: unknown): name is string {
  return (
    typeof name === "string" && !!name.trim() && !/[ \u3000]/u.test(name) && !name.includes("\0")
  );
}
export interface TagCatalogCommands {
  /** Request tag catalog. */
  tagCatalog: { input: Record<string, never>; output: { ticket: string; names: string[] } };
  /** Change tag catalog. */
  changeTagCatalog: {
    input: { ticket: string; action: TagCatalogAction };
    output: { changed: number; undoTicket?: string };
  };
}
