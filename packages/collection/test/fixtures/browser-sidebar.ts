import { openCollection } from "@orbit/anki-core";
import { libraryCommands } from "../../src/native/library.ts";
import { setConfig } from "../../src/native/config.ts";

export function seedSidebar(path: string, moveDestination = false) {
  using core = openCollection(path, { create: true });
  const { createDeck } = libraryCommands(core, "User 1");
  const child = createDeck({ name: "Natural history::Field guide" }).id;
  const rocks = createDeck({ name: "Geology" }).id;
  if (moveDestination) createDeck({ name: "Branch move destination" });
  function add(deckId: number, title: string, tags: string[], type = "Basic", back = "Observed") {
    const { ntid } = core.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: type });
    const note = core.invoke<{ fields: string[]; tags: string[] }>("NewNote", { ntid });
    note.fields = [title, back];
    note.tags = tags;
    const { noteId } = core.invoke<{ noteId: string }>("AddNote", { deckId, note });
    return Number(noteId);
  }
  const moss = add(child, "Moss", ["survey::plot_1"]);
  const fern = add(child, "Fern", ["survey::plotA1"]);
  const shale = add(rocks, "Shale", ["survey::plot_1"], "Basic", "");
  const quartz = add(rocks, "Quartz", [], "Basic (and reversed card)");
  setConfig(core, "savedFilters", { "Field observations": 'deck:"Natural history"' });
  return { moss, fern, shale, quartz };
}
