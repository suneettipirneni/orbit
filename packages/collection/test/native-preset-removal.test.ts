import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openCollection } from "@orbit/anki-core";
import { presetCommands } from "../src/native/decks/presets.ts";
import { limitCommands } from "../src/native/decks/limits.ts";

test("removing a shared preset reassigns atomically, preserves each override, retries and undoes", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-preset-removal-"));
  const path = join(dir, "collection.anki2");
  let core = openCollection(path, { create: true });
  t.after(async () => {
    core.close();
    await rm(dir, { recursive: true, force: true });
  });
  const add = (name: string) => {
    const d = core.invoke<{ name: string }>("NewDeck");
    d.name = name;
    return Number(core.invoke<{ id: string }>("AddDeck", d).id);
  };
  const sibling = add("Sibling");
  const outside = add("Outside");
  let api = presetCommands(core);
  const view = (deckId = 1) => api.deckPresets({ deckId });
  let v = view();
  api.saveDeckPreset({
    ticket: v.ticket,
    presetId: v.assigned,
    copyName: "Custom",
    changes: { learnSteps: [3] },
  });
  const custom = view().assigned;
  const staleMembership = view();
  v = view(sibling);
  api.saveDeckPreset({ ticket: v.ticket, presetId: custom, changes: {} });
  assert.throws(
    () =>
      api.saveDeckPreset({
        ticket: staleMembership.ticket,
        presetId: custom,
        changes: {},
        replacementPresetId: 1,
      }),
    /changed/,
  );
  assert.equal(view().assigned, custom);
  const staleReplacement = view();
  const replacement = view(outside);
  api.saveDeckPreset({ ticket: replacement.ticket, presetId: 1, changes: { learnSteps: [2, 10] } });
  assert.throws(
    () =>
      api.saveDeckPreset({
        ticket: staleReplacement.ticket,
        presetId: custom,
        changes: {},
        replacementPresetId: 1,
      }),
    /changed/,
  );
  assert.equal(view(sibling).assigned, custom);
  const limits = limitCommands(core);
  for (const [deckId, count, retention] of [
    [1, 7, 93],
    [sibling, 19, 88],
  ]) {
    const l = limits.deckLimits({ deckId });
    limits.saveDeckLimits({
      ticket: l.ticket,
      overrides: { ...l.overrides, deckNew: count, todayReview: count + 5 },
    });
    const p = view(deckId);
    api.saveDeckPreset({
      ticket: p.ticket,
      presetId: p.assigned,
      changes: {},
      fsrs: true,
      deckRetentionPercent: retention,
    });
  }
  const beforeLimits = [1, sibling, outside].map(
    (deckId) => limits.deckLimits({ deckId }).overrides,
  );
  const before = view();
  const input = { ticket: before.ticket, presetId: custom, changes: {}, replacementPresetId: 1 };
  assert.throws(
    () => api.saveDeckPreset({ ...input, presetId: 1, replacementPresetId: custom }),
    /Check/,
  );
  assert.throws(() => api.saveDeckPreset({ ...input, replacementPresetId: custom }), /Check/);
  assert.throws(() => api.saveDeckPreset({ ...input, changes: { learnSteps: [4] } }), /Check/);
  api.saveDeckPreset(input);
  assert.equal(
    view().presets.some((p) => p.id === custom),
    false,
  );
  assert.equal(view().assigned, 1);
  assert.equal(view(sibling).assigned, 1);
  assert.equal(view(outside).assigned, 1);
  assert.deepEqual(
    [1, sibling, outside].map((deckId) => limits.deckLimits({ deckId }).overrides),
    beforeLimits,
  );
  assert.equal(view().deckRetentionPercent, 93);
  assert.equal(view(sibling).deckRetentionPercent, 88);
  assert.equal(view().fsrs, true);
  const status = core.invoke("GetUndoStatus");
  api.saveDeckPreset(input);
  assert.deepEqual(core.invoke("GetUndoStatus"), status);
  core.invoke("Undo");
  assert.equal(view().assigned, custom);
  assert.equal(view(sibling).assigned, custom);
  assert.deepEqual(view().presets, before.presets);
  core.invoke("Redo");
  assert.equal(view().assigned, 1);
  core.close();
  core = openCollection(path);
  api = presetCommands(core);
  assert.equal(
    view().presets.some((p) => p.id === custom),
    false,
  );
  assert.equal(view(sibling).deckRetentionPercent, 88);
});
