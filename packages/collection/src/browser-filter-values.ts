import type { DatabaseSync } from "node:sqlite";
import { withReadOnlyCollection } from "./read-only-collection.ts";
import { tmpdir } from "node:os";
import type { Commands } from "@orbit/contracts";
import { foldAnkiName, withAnkiMetadataRead } from "@orbit/anki-renderer/node";
import { tagCaseFold } from "./tag-case-fold.ts";

type Field = Commands["browserFilterValues"]["input"]["field"];

function sortedDistinct(names: Iterable<string>, fold: (name: string) => string) {
  const distinct = new Map<string, string>();
  for (const name of names) {
    const key = fold(name);
    if (!distinct.has(key)) distinct.set(key, name);
  }
  return [...distinct]
    .map(([key, name]) => ({ key: Buffer.from(key), name }))
    .sort((a, b) => Buffer.compare(a.key, b.key))
    .map((row) => row.name);
}

function* tagPaths(tags: Iterable<string>) {
  for (const tag of tags) {
    let parent = "";
    for (const component of tag.split("::")) {
      parent = parent ? parent + "::" + component : component;
      yield parent;
    }
  }
}

const namesQuery = {
  deck: "SELECT name FROM decks NOT INDEXED",
  tag: "SELECT tag AS name FROM tags NOT INDEXED",
  note: "SELECT name FROM notetypes NOT INDEXED",
  card: "SELECT name FROM templates NOT INDEXED ORDER BY ntid, ord",
} satisfies Record<Field, string>;

export async function readBrowserFilterValues(path: string, field: Field) {
  function read(db: DatabaseSync) {
    const names = db
      .prepare(namesQuery[field])
      .all()
      .map((row) => String(row.name));
    if (field === "tag") return sortedDistinct(tagPaths(names), tagCaseFold);
    const sorted = sortedDistinct(names, foldAnkiName);
    return field === "deck" ? sorted.map((name) => name.replaceAll("\u001f", "::")) : sorted;
  }
  // Decks and note types have rowids and can be scanned by stock SQLite on every host.
  return field === "deck" || field === "note"
    ? withReadOnlyCollection(path, read)
    : withAnkiMetadataRead(path, tmpdir(), read);
}
