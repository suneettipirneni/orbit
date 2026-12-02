import { latexSettings, saveLatexSettings } from "./latex-settings.ts";
import { typeRestoreCommands } from "./restore-type.ts";
import { typeDeletionCommands } from "./delete-type.ts";
import { conversionCommands } from "./convert.ts";
import { deletionCommands } from "./delete.ts";
import { replacementCommands } from "./replace.ts";
import type { CoreCollection } from "@orbit/anki-core";
import { isStockNoteType, type Commands } from "@orbit/contracts";
import { saveFields } from "./fields.ts";
import { previewLayout, saveLayout } from "./layout.ts";
import { modelFor, uniqueName } from "./model.ts";
import { noteCommands } from "./notes.ts";

export function editorCommands(core: CoreCollection) {
  return {
    ...noteCommands(core),
    latexSettings: ({ modelId }: Commands["latexSettings"]["input"]) =>
      latexSettings(core, modelId),
    saveLatexSettings: (input: Commands["saveLatexSettings"]["input"]) =>
      saveLatexSettings(core, input),
    ...conversionCommands(core),
    ...deletionCommands(core),
    ...typeDeletionCommands(core),
    ...typeRestoreCommands(core),
    ...replacementCommands(core),
    createStockType({ kind, name }: Commands["createStockType"]["input"]) {
      if (!isStockNoteType(kind)) throw Error("Choose a built-in note type.");
      const chosenName = uniqueName(core, name);
      const { json } = core.invoke<{ json: string }>("GetStockNotetypeLegacy", { kind });
      // Replace only the name. SQLite preserves signed 64-bit identifiers in
      // Anki's JSON that would otherwise round-trip through JavaScript numbers.
      const [[model]] = core.query("SELECT json_set(?, '$.name', ?)", [
        Buffer.from(json, "base64").toString("utf8"),
        chosenName,
      ]);
      const result = core.invoke<{ id: string }>("AddNotetypeLegacy", {
        json: Buffer.from(String(model)).toString("base64"),
      });
      return { id: Number(result.id) };
    },
    cloneType({ modelId, name }: Commands["cloneType"]["input"]) {
      const model = modelFor(core, modelId);
      model.name = uniqueName(core, name);
      model.id = "0";
      delete model.config.originalId;
      return { id: Number(core.invoke<{ id: string }>("AddNotetype", model).id) };
    },
    saveFields: (input: Commands["saveFields"]["input"]) => saveFields(core, input),
    saveLayout: (input: Commands["saveLayout"]["input"]) => saveLayout(core, input),
    previewLayout: (input: Commands["previewLayout"]["input"]) => previewLayout(core, input),
  };
}
