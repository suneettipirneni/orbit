import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openCollection } from "@orbit/anki-core";
import { presetCommands } from "../src/native/decks/presets.ts";

test("unused presets edit, reset and remove without reassignment; preserve retry, undo and conflicts", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-unused-preset-"));
  const path = join(dir, "collection.anki2");
  let core = openCollection(path, { create: true });
  t.after(async () => {
    core.close();
    await rm(dir, { recursive: true, force: true });
  });
  let api = presetCommands(core);
  const view = () => api.deckPresets({ deckId: 1 });
  let v = view();
  const defaults = v.presets[0]!.settings;
  api.saveDeckPreset({ ticket: v.ticket, presetId: v.assigned, copyName: "Unused", changes: {} });
  const unused = view().assigned;
  v = view();
  api.saveDeckPreset({ ticket: v.ticket, presetId: 1, changes: {} });
  const find = () => view().presets.find((p) => p.id === unused);
  assert.equal(find()!.decks, 0);
  const decks = () => core.query("select id, name, common, kind from decks order by id");
  const beforeDecks = decks();
  v = view();
  const input = {
    ticket: v.ticket,
    presetId: unused,
    preserveAssignment: true,
    rename: "Prepared",
    changes: { learnSteps: [4, 12], disableAutoplay: true },
  };
  for (const disallowed of [
    { fsrs: true },
    { deckRetentionPercent: 92 },
    { applyToChildren: true },
    { copyName: "Another" },
  ]) {
    assert.throws(() => api.saveDeckPreset({ ...input, ...disallowed }), /Check/);
  }
  api.saveDeckPreset(input);
  assert.equal(view().assigned, 1);
  assert.equal(find()!.name, "Prepared");
  assert.deepEqual(find()!.settings.learnSteps, [4, 12]);
  assert.deepEqual(decks(), beforeDecks);
  const undo = core.invoke("GetUndoStatus");
  api.saveDeckPreset(input);
  assert.deepEqual(core.invoke("GetUndoStatus"), undo);
  core.invoke("Undo");
  assert.equal(find()!.name, "Unused");
  assert.throws(() => api.saveDeckPreset(input), /changed/);
  core.invoke("Redo");
  const edited = find();
  v = view();
  api.saveDeckPreset({
    ticket: v.ticket,
    presetId: unused,
    preserveAssignment: true,
    restoreDefaults: true,
    changes: {},
  });
  assert.deepEqual(find()!.settings, defaults);
  assert.equal(find()!.name, "Prepared");
  assert.equal(view().assigned, 1);
  core.invoke("Undo");
  assert.deepEqual(find(), edited);
  v = view();
  const remove = {
    ticket: v.ticket,
    presetId: unused,
    preserveAssignment: true,
    replacementPresetId: 1,
    changes: {},
  };
  api.saveDeckPreset(remove);
  assert.equal(find(), undefined);
  assert.equal(view().assigned, 1);
  const removedUndo = core.invoke("GetUndoStatus");
  api.saveDeckPreset(remove);
  assert.deepEqual(core.invoke("GetUndoStatus"), removedUndo);
  core.invoke("Undo");
  assert.deepEqual(find(), edited);
  const stale = view();
  v = view();
  api.saveDeckPreset({ ticket: v.ticket, presetId: unused, changes: {} });
  assert.throws(
    () =>
      api.saveDeckPreset({
        ticket: stale.ticket,
        presetId: unused,
        preserveAssignment: true,
        changes: { learnSteps: [6] },
      }),
    /changed/,
  );
  core.invoke("Undo");
  core.close();
  core = openCollection(path);
  api = presetCommands(core);
  assert.equal(view().assigned, 1);
  assert.deepEqual(find(), edited);
});
