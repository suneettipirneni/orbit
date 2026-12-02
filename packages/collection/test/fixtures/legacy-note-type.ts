import { openCollection } from "@orbit/anki-core";
import { modelFor, updateModel } from "../../src/native/editor/model.ts";
import { seedBrowserAppearance } from "./browser-appearance.ts";

export function seedLegacyNoteType(path: string) {
  const { reverse } = seedBrowserAppearance(path);
  using core = openCollection(path);
  const modelId = Number(core.query("SELECT mid FROM notes WHERE id=?", [reverse.noteId])[0][0]);
  const model = modelFor(core, modelId);
  model.name = "Astronomy glossary";
  model.config.originalStockKind = "ORIGINAL_STOCK_KIND_UNKNOWN";
  model.fields.push({ name: "Source", config: { ...model.fields[1].config, id: "755" } });
  updateModel(core, model);
  const note = core.invoke<{ fields: string[] }>("GetNote", { nid: reverse.noteId });
  note.fields[2] = "Star atlas";
  core.invoke("UpdateNotes", { notes: [note] });
  return { ...reverse, modelId };
}
