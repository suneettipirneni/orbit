import { templateFiles } from "./template-files.ts";
import { fieldMediaReferences, modelMediaReferences } from "../media-references.ts";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { decodeEntities, stripTags } from "../template/html.ts";
import { snapshotModels } from "../template/snapshot.ts";

// Normal names in fields are explicit media references. Template resources use
// Anki's underscore convention, including quoted names inside template scripts.
function* fieldMedia(field: string, svg: boolean) {
  yield* fieldMediaReferences(field);
  const math = /\[latex\](.+?)\[\/latex\]|\[\$\](.+?)\[\/\$\]|\[\$\$\](.+?)\[\/\$\$\]/gis;
  for (const [, latex, inline, display] of field.matchAll(math)) {
    const raw =
      latex ??
      (inline === undefined
        ? "\\begin{displaymath}" + display + "\\end{displaymath}"
        : "$" + inline + "$");
    const source = decodeEntities(stripTags(raw.replace(/<br(?: \/)?>|<div>/gi, "\n")));
    yield "latex-" + createHash("sha1").update(source).digest("hex") + (svg ? ".svg" : ".png");
  }
}

export function deckMediaNames(databasePath: string) {
  const models = snapshotModels(databasePath);
  const names = new Set<string>();
  function add(name: string) {
    if (name && name !== "." && name !== ".." && !/[\\/\0]/.test(name))
      names.add(name.normalize("NFC"));
  }
  const generated = new Map<string, ReturnType<typeof templateFiles>>();
  for (const [id, model] of models) {
    const patterns = templateFiles(model);
    if (patterns.size) generated.set(id, patterns);
    for (const name of modelMediaReferences(model)) if (!patterns.has(name)) add(name);
  }
  const db = new DatabaseSync(databasePath, { readOnly: true, allowExtension: false });
  try {
    const notes = db.prepare("select cast(mid as text) as typeId, flds from notes");
    for (const note of notes.iterate()) {
      const svg = !!models.get(String(note.typeId))?.latexsvg;
      const fields = String(note.flds).split("\x1f");
      for (const filename of generated.get(String(note.typeId))?.values() ?? []) {
        // A long answer is valid note text but cannot name a file on disk.
        const name = filename(fields);
        if (Buffer.byteLength(name) <= 255) add(name);
      }
      for (const field of fields) for (const name of fieldMedia(field, svg)) add(name);
    }
  } finally {
    db.close();
  }
  return names;
}
