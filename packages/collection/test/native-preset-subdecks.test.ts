import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openCollection } from "@orbit/anki-core";
import { presetCommands } from "../src/native/decks/presets.ts";
import { limitCommands } from "../src/native/decks/limits.ts";

test("apply to subdecks is atomic, copies native overrides, excludes neighboring branches, and rejects stale scope", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-preset-branch-"));
  const path = join(dir, "collection.anki2");
  let core = openCollection(path, { create: true });
  t.after(async () => {
    core.close();
    await rm(dir, { recursive: true, force: true });
  });
  const add = (name: string) => {
    const deck = core.invoke<{ name: string }>("NewDeck");
    deck.name = name;
    return Number(core.invoke<{ id: string }>("AddDeck", deck).id);
  };
  const child = add("Default::Child");
  const grandchild = add("Default::Child::Grandchild");
  const neighbor = add("Default neighbor");
  let api = presetCommands(core);
  const view = (deckId = 1) => api.deckPresets({ deckId });
  const childView = view(child);
  api.saveDeckPreset({
    ticket: childView.ticket,
    presetId: childView.assigned,
    copyName: "Child preset",
    changes: {},
  });
  let limits = limitCommands(core);
  const parentLimits = limits.deckLimits({ deckId: 1 });
  limits.saveDeckLimits({
    ticket: parentLimits.ticket,
    overrides: { ...parentLimits.overrides, deckNew: 7, todayReview: 13 },
  });
  const childLimits = limits.deckLimits({ deckId: child });
  limits.saveDeckLimits({
    ticket: childLimits.ticket,
    overrides: { ...childLimits.overrides, deckNew: 99, deckReview: 400 },
  });
  for (const [deckId, retention] of [
    [1, 95],
    [child, 80],
  ]) {
    const v = view(deckId);
    api.saveDeckPreset({
      ticket: v.ticket,
      presetId: v.assigned,
      changes: {},
      fsrs: true,
      deckRetentionPercent: retention,
    });
  }
  const parent = view();
  assert.deepEqual([...parent.subdecks].sort(), ["Default::Child", "Default::Child::Grandchild"]);
  const input = {
    ticket: parent.ticket,
    presetId: parent.assigned,
    changes: {},
    applyToChildren: true,
  };
  const previous = [view(child).assigned, view(grandchild).assigned];
  const neighborBefore = limits.deckLimits({ deckId: neighbor }).overrides;
  api.saveDeckPreset(input);
  const undo = core.invoke("GetUndoStatus");
  api.saveDeckPreset(input);
  assert.deepEqual(core.invoke("GetUndoStatus"), undo);
  for (const deckId of [child, grandchild]) {
    assert.equal(view(deckId).assigned, parent.assigned);
    assert.equal(view(deckId).deckRetentionPercent, 95);
    assert.deepEqual(
      limits.deckLimits({ deckId }).overrides,
      limits.deckLimits({ deckId: 1 }).overrides,
    );
  }
  assert.deepEqual(limits.deckLimits({ deckId: neighbor }).overrides, neighborBefore);
  core.invoke("Undo");
  assert.deepEqual([view(child).assigned, view(grandchild).assigned], previous);
  assert.equal(limits.deckLimits({ deckId: child }).overrides.deckNew, 99);
  const stale = view();
  add("Default::Later");
  assert.throws(() => api.saveDeckPreset({ ...input, ticket: stale.ticket }), /changed/);
  const changed = view();
  const overrides = limits.deckLimits({ deckId: child });
  limits.saveDeckLimits({
    ticket: overrides.ticket,
    overrides: { ...overrides.overrides, deckNew: 100 },
  });
  assert.throws(() => api.saveDeckPreset({ ...input, ticket: changed.ticket }), /subdecks changed/);
  api.saveDeckPreset({ ...input, ticket: view().ticket });
  core.close();
  core = openCollection(path);
  api = presetCommands(core);
  limits = limitCommands(core);
  assert.equal(view(child).assigned, parent.assigned);
  assert.equal(limits.deckLimits({ deckId: child }).overrides.deckNew, 7);
});
