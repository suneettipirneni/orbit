import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import type { CoreCollection } from "@orbit/anki.js";

const records = readFileSync(
  new URL("./note-type-records.sql", import.meta.resolve("@orbit/anki.js/node/template")),
  "utf8",
);

export interface Field {
  /** Name identifying this field. */
  name: string;
  /** Zero-based position in Anki's stored order. */
  ord?: { val: number };
  /** Configuration supplied by the collection. */
  config: {
    id?: string;
    fontName: string;
    fontSize: number;
    rtl: boolean;
    sticky: boolean;
    plainText: boolean;
    collapsed: boolean;
    excludeFromSearch: boolean;
    description: string;
    preventDeletion?: boolean;
  };
}
interface Template {
  /** Name identifying the template within its note type. */
  name: string;
  /** Zero-based position in Anki's stored order. */
  ord?: { val: number };
  /** Configuration supplied by the collection. */
  config: {
    id?: string;
    qFormat: string;
    aFormat: string;
    qFormatBrowser?: string;
    aFormatBrowser?: string;
    targetDeckId?: string;
    browserFontName?: string;
    browserFontSize?: number;
  };
}
export interface Model {
  /** Identifier for this model. */
  id: string;
  /** Name identifying this model. */
  name: string;
  /** Configuration supplied by the collection. */
  config: {
    kind: "KIND_CLOZE" | "KIND_NORMAL";
    css: string;
    sortFieldIdx: number;
    originalId?: string;
    originalStockKind: string;
    latexPre: string;
    latexPost: string;
    latexSvg: boolean;
  };
  /** Templates included in this model. */
  templates: Template[];
  /** Note fields in schema order. */
  fields: Field[];
}
export interface Note {
  /** Identifier for this note. */
  id: string;
  /** Portable note identifier preserved across collections. */
  guid: string;
  /** Identifier of the Anki note type. */
  notetypeId: string;
  /** Note fields in schema order. */
  fields: string[];
  /** Tags included in this note. */
  tags: string[];
}

export function modelFor(core: CoreCollection, id: number | string) {
  try {
    return core.invoke<Model>("GetNotetype", { ntid: id });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ANKI_NOT_FOUND_ERROR")
      throw Error("This note type is no longer in the collection.");
    throw error;
  }
}
export function modelRevision(core: CoreCollection, id: number) {
  const digest = createHash("sha256").update(core.databasePath).update("\0");
  for (const [record] of core.query(records, [id])) digest.update(String(record)).update("\n");
  return digest.digest("hex");
}
export function requireRevision(
  core: CoreCollection,
  id: number,
  expected: string,
  message: string,
) {
  if (modelRevision(core, id) !== expected) throw Error(message);
}
export function uniqueName(core: CoreCollection, value: string, allowId?: number) {
  const name = value.replaceAll('"', "").trim().normalize("NFC");
  // Field, template and model names cannot contain Anki’s record separator.
  // oxlint-disable-next-line no-control-regex
  if (!name || /[\n\r\x00\x1f]/u.test(name)) throw Error("Enter a valid note type name.");
  const existing = core.query("SELECT id FROM notetypes WHERE name = ?", [name])[0];
  if (existing && existing[0] !== allowId) throw Error("A note type already has this name.");
  return name;
}
export function newPartId() {
  return randomBytes(8).readBigInt64LE().toString();
}
export function updateModel(core: CoreCollection, model: Model) {
  try {
    core.invoke("UpdateNotetype", model);
  } catch (error) {
    if (
      (error as NodeJS.ErrnoException).code !== "ANKI_CARD_TYPE_ERROR" ||
      !(error instanceof Error)
    )
      throw error;
    throw Error(
      core.invoke<{ val: string }>("StripHtml", {
        text: error.message.replaceAll("<br>", " "),
        mode: "NORMAL",
      }).val,
    );
  }
}
