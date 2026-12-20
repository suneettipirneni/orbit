// Work with Anki's human-readable paths. Stored SQLite names and tag searches
// have their own encoding and comparison rules.
export function joinDeckPath(parent: string | undefined, name: string) {
  return parent ? parent + "::" + name : name;
}

export function parentDeckPath(path: string) {
  const separator = path.lastIndexOf("::");
  return separator < 0 ? undefined : path.slice(0, separator);
}

export function deckLeaf(path: string) {
  return path.split("::").at(-1)!;
}

export function isSubdeck(path: string, parent: string) {
  return path.startsWith(parent + "::");
}

export function hasEmptyDeckPart(path: string) {
  return path.split("::").some((part) => !part.trim());
}

// Organize edits a single name. Creation can accept a full path instead.
export function normalizeDeckLeaf(name: string) {
  return name.normalize("NFC").replace(/^[\s:]+|[\s:]+$/g, "");
}

export function nearestDeckEntry<T>(entries: ReadonlyMap<string, T>, path: string | undefined) {
  while (path !== undefined) {
    const entry = entries.get(path);
    if (entry !== undefined) return entry;
    path = parentDeckPath(path);
  }
}
