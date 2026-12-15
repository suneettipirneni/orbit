// Keep the question set and historical grades identical across launches.
// A local run opens the same database without enrollment. A paired run
// enables capture only after setup, so the first upload is a real grade.
import assert from "node:assert/strict";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { openCollection, type CoreCollection } from "@orbit/anki-core";
import { limitCommands } from "../../../packages/collection/src/native/decks/limits.ts";
import { fixture } from "./fixture.ts";
import { seed } from "./navigation/profile.ts";

export function largeLibrary(t: TestContext) {
  // Leave a clean interval between the baseline and remote replay.
  // Only the student's own measured answers count towards today.
  const historyEnd = Date.now() - 7 * 86400000;
  const path = seed(fixture(t).mac, historyEnd);
  using db = openCollection(path);
  // Keep the note edited by the replay fixture outside today's queue.
  db.query("UPDATE cards SET queue=-1 WHERE nid=(SELECT max(id) FROM notes)");
  const answers = prompts(db);
  assert.equal(answers.size, 100000);
  return { path, historyEnd, answers };
}
export type ReviewLibrary = ReturnType<typeof largeLibrary>;

export function prepareCards(
  db: CoreCollection,
  mac: string,
  local: boolean,
  turns: number,
  library?: ReviewLibrary,
) {
  if (turns >= 20) {
    const limits = limitCommands(db);
    const { ticket, overrides } = limits.deckLimits({ deckId: 1 });
    limits.saveDeckLimits({
      ticket,
      overrides: { ...overrides, deckNew: turns + 1, deckReview: turns + 1 },
    });
  }
  if (library) return library.answers;

  const { ntid } = db.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
  function add(fields: string[]) {
    const note = db.invoke<{ fields: string[] }>("NewNote", { ntid });
    note.fields = fields;
    db.invoke("AddNote", { note, deckId: "1" });
  }
  if (local) {
    using source = openCollection(join(mac, "collection.anki2"));
    for (const [fields] of source.query("SELECT flds FROM notes ORDER BY id"))
      add(String(fields).split("\x1f"));
  }
  for (let n = 2; n < Math.max(26, turns + 3); n++)
    add(["What is " + n + " squared?", String(n ** 2)]);
  return prompts(db);
}

function prompts(db: CoreCollection) {
  const answers = new Map<string, string>();
  for (const [fields] of db.query("SELECT flds FROM notes")) {
    const [question, answer] = String(fields).split("\x1f");
    answers.set(question, answer);
  }
  return answers;
}
