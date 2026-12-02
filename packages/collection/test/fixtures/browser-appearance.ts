import { openCollection } from "@orbit/anki-core";
import type { ModelRecord } from "../../src/native/browser/records.ts";

export function seedBrowserAppearance(path: string) {
  using core = openCollection(path, { create: true });
  function add(type: string, fields: string[], fonts: [string, number][] = []) {
    const { ntid } = core.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: type });
    if (fonts.length) {
      const model = core.invoke<ModelRecord>("GetNotetype", { ntid });
      for (const [index, [browserFontName, browserFontSize]] of fonts.entries())
        Object.assign(model.templates[index].config, { browserFontName, browserFontSize });
      model.fields[model.config.sortFieldIdx].config.rtl = true;
      core.invoke("UpdateNotetype", model);
    }
    const note = core.invoke<{ fields: string[] }>("NewNote", { ntid });
    note.fields = fields;
    const { noteId } = core.invoke<{ noteId: string }>("AddNote", { note, deckId: 1 });
    const cards = core
      .query("SELECT id FROM cards WHERE nid=? ORDER BY ord", [Number(noteId)])
      .map(([id]) => Number(id));
    return { noteId: Number(noteId), cards };
  }
  return {
    reverse: add(
      "Basic (and reversed card)",
      ["ABC · سماء", "Sky"],
      [
        ["Times New Roman", 22],
        ["Menlo", 18],
      ],
    ),
    cloze: add("Cloze", ["{{c1::Cedar}} and {{c2::pine}}", "Trees"], [["Georgia", 17]]),
    normal: add("Basic", ["North", "South"]),
  };
}
