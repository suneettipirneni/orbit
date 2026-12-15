// Keep the question set and historical grades identical across launches.
// A local run opens the same database without enrollment. A paired run
// enables capture only after setup, so the first upload is a real grade.
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { openCollection, type CoreCollection } from "@orbit/anki-core";
import { limitCommands } from "../../../packages/collection/src/native/decks/limits.ts";
import { fixture } from "./fixture.ts";
import { seed } from "./navigation/profile.ts";

export function largeLibrary(t: TestContext, rich = false) {
  // Leave a clean interval between the baseline and remote replay.
  // Only the student's own measured answers count towards today.
  const historyEnd = Date.now() - 7 * 86400000;
  const path = seed(fixture(t).mac, historyEnd);
  using db = openCollection(path);
  // Keep the note edited by the replay fixture outside today's queue.
  db.query("UPDATE cards SET queue=-1 WHERE nid=(SELECT max(id) FROM notes)");
  const answers = prompts(db);
  assert.equal(answers.size, 100000);
  if (rich) {
    // Keep the same 100k cards and million reviews. Only the first 1,001
    // are due today, enough for the longest run plus the reconnect grade.
    // Reuse one image to measure a warm attachment, not network transfer.
    const detail = "The Moon reflects sunlight. Its visible phase changes as it orbits Earth. ";
    const text = detail.repeat(256).trim();
    const markup = '<img src="lunar-phases.png"><strong>' + text + "</strong>";
    db.query("UPDATE cards SET due=100000 WHERE id > (SELECT min(id)+1000 FROM cards)");
    const due = db.query("SELECT flds FROM notes WHERE id IN (SELECT nid FROM cards WHERE due=0)");
    assert.equal(due.length, 1001);
    for (const [fields] of due) {
      const [question, answer] = String(fields).split("\x1f");
      answers.set(question, answer + " " + text);
    }
    db.query("UPDATE notes SET flds=flds||? WHERE id IN (SELECT nid FROM cards WHERE due=0)", [
      " " + markup,
    ]);
  }
  return { path, historyEnd, answers, rich };
}
export type ReviewLibrary = ReturnType<typeof largeLibrary>;

export function installReviewImage(directory: string) {
  mkdirSync(directory, { recursive: true });
  copyFileSync(
    new URL("../../desktop/test/fixtures/lunar-phases.png", import.meta.url),
    join(directory, "lunar-phases.png"),
  );
}

export function prepareReviewLimits(db: CoreCollection, turns: number) {
  if (turns >= 20) {
    const limits = limitCommands(db);
    const { ticket, overrides } = limits.deckLimits({ deckId: 1 });
    limits.saveDeckLimits({
      ticket,
      overrides: { ...overrides, deckNew: turns + 1, deckReview: turns + 1 },
    });
  }
}

export function prepareCards(
  db: CoreCollection,
  mac: string,
  local: boolean,
  turns: number,
  library?: ReviewLibrary,
) {
  prepareReviewLimits(db, turns);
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
