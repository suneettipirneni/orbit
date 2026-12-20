import { randomBytes } from "node:crypto";
import type { CoreCollection } from "@orbit/anki.js";
import type { CardTemplate, NoteType } from "../../types.ts";

interface Model {
  /** Identifier for this model. */
  id: string;
  /** Name identifying this model. */
  name: string;
  /** Note fields in schema order. */
  fields: { name: string }[];
  /** Templates included in this model. */
  templates: { name: string; config: { qFormat: string; aFormat: string } }[];
  /** Configuration supplied by the collection. */
  config: { kind: string; css: string };
}

function model(core: CoreCollection, ntid: number | string) {
  return core.invoke<Model>("GetNotetype", { ntid });
}

function describe(type: Model): NoteType {
  return {
    id: Number(type.id),
    name: type.name,
    css: type.config.css,
    kind: type.config.kind === "KIND_CLOZE" ? "cloze" : "standard",
    fields: type.fields.map((field) => field.name),
    templates: type.templates.map(({ name, config }) => ({
      name,
      question: config.qFormat,
      answer: config.aFormat,
    })),
  };
}

export function listNoteTypes(core: CoreCollection) {
  const { entries } = core.invoke<{ entries: { id: string }[] }>("GetNotetypeNames");
  return entries.map(({ id }) => describe(model(core, id)));
}

export function createNoteType(core: CoreCollection, spec: Omit<NoteType, "id">) {
  if (core.query("SELECT id FROM notetypes WHERE name = ?", [spec.name]).length)
    throw Error("A note type with that name already exists.");
  const { json } = core.invoke<{ json: string }>("GetStockNotetypeLegacy", { kind: "KIND_BASIC" });
  // Use upstream's pristine default LaTeX preamble and field font even if the user edited Basic.
  const stock: { latexPre: string; latexPost: string; flds: { font: string; size: number }[] } =
    JSON.parse(Buffer.from(json, "base64").toString("utf8"));
  // These stable signed 64-bit identities are used when merging note types across collections.
  const newIdentity = () => randomBytes(8).readBigInt64LE().toString();
  const { id } = core.invoke<{ id: string }>("AddNotetype", {
    name: spec.name,
    config: {
      kind: spec.kind === "cloze" ? "KIND_CLOZE" : "KIND_NORMAL",
      css: spec.css,
      latexPre: stock.latexPre,
      latexPost: stock.latexPost,
      originalStockKind: "ORIGINAL_STOCK_KIND_BASIC",
    },
    fields: spec.fields.map((name) => ({
      name,
      config: { id: newIdentity(), fontName: stock.flds[0].font, fontSize: stock.flds[0].size },
    })),
    templates: spec.templates.map(({ name, question, answer }) => ({
      name,
      config: { id: newIdentity(), qFormat: question, aFormat: answer },
    })),
  });
  return Number(id);
}

export interface TemplateEdits {
  /** Styles shared by the card templates. */
  css?: string;
  /** Templates included in this template edits. */
  templates?: Array<Partial<CardTemplate> & { ordinal: number }>;
}

export function updateTemplates(core: CoreCollection, id: number, edits: TemplateEdits) {
  const type = model(core, id);
  if (edits.css !== undefined) type.config.css = edits.css;
  for (const edit of edits.templates ?? []) {
    const template = type.templates[edit.ordinal];
    if (!Number.isInteger(edit.ordinal) || !template) throw Error("Unknown template ordinal.");
    if (edit.name !== undefined) template.name = edit.name;
    if (edit.question !== undefined) template.config.qFormat = edit.question;
    if (edit.answer !== undefined) template.config.aFormat = edit.answer;
  }
  core.invoke("UpdateNotetype", type);
  return describe(model(core, id));
}
