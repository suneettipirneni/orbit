import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openCollection } from "@orbit/anki-core";
import { validPresetChange } from "@orbit/contracts";
import { presetCommands } from "../src/native/decks/presets.ts";
import { studyTiming } from "../src/native/library.ts";
import { seedBrowserToggles } from "./fixtures/browser-toggles.ts";

test("FSRS reschedule is opt-in, changes existing schedules, retries once and undoes", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-fsrs-reschedule-"));
  const path = join(dir, "collection.anki2");
  const [card] = seedBrowserToggles(path);
  const core = openCollection(path);
  t.after(async () => {
    core.close();
    await rm(dir, { recursive: true, force: true });
  });
  const timing = studyTiming(core);
  const original = core.invoke<object>("GetCard", { cid: card.id });
  core.invoke("UpdateCards", {
    cards: [{ ...original, ctype: 2, queue: 2, due: timing.today + 100, interval: 100, reps: 3 }],
  });
  for (const days of [20, 10, 5]) {
    core.query("insert into revlog values (?,?,0,3,10,5,2500,1500,1)", [
      Math.floor((timing.cutoff - days * 86400) * 1000),
      card.id,
    ]);
  }
  const api = presetCommands(core);
  const payload = () => {
    const view = api.deckPresets({ deckId: 1 });
    return { ticket: view.ticket, presetId: view.assigned, changes: {} };
  };
  const schedules = () => core.query("select id,due,ivl,queue from cards order by id");
  const before = schedules();
  const off = payload();
  assert.equal(validPresetChange({ ...off, fsrsReschedule: "yes" }), false);
  assert.throws(() => api.saveDeckPreset({ ...off, fsrsReschedule: true }), /Enable FSRS/);
  api.saveDeckPreset({ ...off, fsrs: true, retentionPercent: 97 });
  assert.deepEqual(schedules(), before, "Default saves preserve due dates and intervals");
  core.invoke("Undo");
  const on = { ...payload(), fsrs: true, retentionPercent: 97, fsrsReschedule: true };
  api.saveDeckPreset(on);
  const after = schedules();
  assert.notDeepEqual(after[0], before[0], "Opt-in must actually reschedule the review card");
  assert.deepEqual(after.slice(1), before.slice(1), "New cards retain their positions");
  const history = core.invoke("GetUndoStatus");
  api.saveDeckPreset(on);
  assert.deepEqual(schedules(), after);
  assert.deepEqual(core.invoke("GetUndoStatus"), history, "Retry must not reschedule twice");
  core.invoke("Undo");
  assert.deepEqual(schedules(), before);
  assert.equal(api.deckPresets({ deckId: 1 }).fsrs, false);
  core.invoke("Redo");
  assert.deepEqual(schedules(), after);
});
