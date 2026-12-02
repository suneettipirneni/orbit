import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openCollection } from "@orbit/anki-core";
import { presetCommands } from "../src/native/decks/presets.ts";
import { limitCommands } from "../src/native/decks/limits.ts";
import { seedBrowserToggles } from "./fixtures/browser-toggles.ts";

test("restoring defaults preserves preset identity, overrides and global scheduler with retry and undo", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-preset-reset-"));
  const path = join(dir, "collection.anki2");
  seedBrowserToggles(path);
  let core = openCollection(path);
  t.after(async () => {
    core.close();
    await rm(dir, { recursive: true, force: true });
  });
  let api = presetCommands(core);
  const view = (deckId = 1) => api.deckPresets({ deckId });
  const selected = () => {
    const v = view();
    return v.presets.find((p) => p.id === v.assigned)!;
  };
  const initial = selected();
  const deck = core.invoke<{ name: string }>("NewDeck");
  deck.name = "Shared";
  const sharedId = Number(core.invoke<{ id: string }>("AddDeck", deck).id);
  let v = view();
  api.saveDeckPreset({
    ticket: v.ticket,
    presetId: v.assigned,
    rename: "Shared custom",
    changes: { learnSteps: [3, 12], historicalRetention: 0.8, disableAutoplay: true },
    fsrs: true,
    deckRetentionPercent: 93,
  });
  const limits = limitCommands(core);
  const l = limits.deckLimits({ deckId: 1 });
  limits.saveDeckLimits({
    ticket: l.ticket,
    overrides: { ...l.overrides, deckNew: 7, todayReview: 13 },
  });
  const overrides = limits.deckLimits({ deckId: 1 }).overrides;
  const before = selected();
  core.query("update cards set type=2,queue=2,due=100,ivl=100,reps=3");
  const schedules = () => core.query("select id,due,ivl,queue from cards order by id");
  const beforeSchedules = schedules();
  v = view();
  const input = { ticket: v.ticket, presetId: v.assigned, changes: {}, restoreDefaults: true };
  assert.throws(() => api.saveDeckPreset({ ...input, changes: { learnSteps: [20] } }), /Check/);
  assert.throws(() => api.saveDeckPreset({ ...input, fsrs: false }), /Check/);
  api.saveDeckPreset(input);
  assert.deepEqual(schedules(), beforeSchedules);
  assert.equal(selected().name, "Shared custom");
  assert.equal(selected().id, initial.id);
  assert.deepEqual(selected().settings, initial.settings);
  assert.equal(view().fsrs, true);
  assert.equal(view().deckRetentionPercent, 93);
  assert.equal(view(sharedId).assigned, initial.id);
  assert.deepEqual(limits.deckLimits({ deckId: 1 }).overrides, overrides);
  const status = core.invoke("GetUndoStatus");
  api.saveDeckPreset(input);
  assert.deepEqual(core.invoke("GetUndoStatus"), status);
  core.invoke("Undo");
  assert.deepEqual(selected(), before);
  core.invoke("Redo");
  assert.deepEqual(selected().settings, initial.settings);
  assert.throws(
    () =>
      api.saveDeckPreset({ ticket: v.ticket, presetId: v.assigned, changes: { learnSteps: [5] } }),
    /changed/,
  );
  core.close();
  core = openCollection(path);
  api = presetCommands(core);
  assert.deepEqual(selected().settings, initial.settings);
  assert.equal(view().deckRetentionPercent, 93);
  assert.equal(view().fsrs, true);
});
