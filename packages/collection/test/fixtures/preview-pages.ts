import { openCollection } from "@orbit/anki-core";

export function seedModeSelection(path: string) {
  seedPreviewPages(path);
  using core = openCollection(path);
  const { ntid } = core.invoke<{ ntid: string }>("GetNotetypeIdByName", {
    val: "Basic (and reversed card)",
  });
  const note = core.invoke<{ fields: string[] }>("NewNote", { ntid });
  note.fields = ["Sibling specimen", "Sibling answer"];
  core.invoke("AddNote", { deckId: 1, note });
}

export function seedPreviewPages(path: string) {
  using core = openCollection(path, { create: true });
  const { ntid } = core.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
  for (let index = 0; index < 55; index++) {
    const note = core.invoke<{ fields: string[] }>("NewNote", { ntid });
    note.fields = [`Specimen ${String(index).padStart(2, "0")}`, "Description"];
    core.invoke("AddNote", { deckId: 1, note });
  }
}
