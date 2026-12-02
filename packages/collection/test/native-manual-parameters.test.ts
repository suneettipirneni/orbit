import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openCollection } from "@orbit/anki-core";
import { presetCommands } from "../src/native/decks/presets.ts";

test("manual FSRS parameters validate, persist, reset and participate in undo", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "orbit-manual-parameters-"));
  const path = join(directory, "collection.anki2");
  let core = openCollection(path, { create: true });
  t.after(async () => {
    core.close();
    await rm(directory, { recursive: true, force: true });
  });
  let api = presetCommands(core);
  const view = () => api.deckPresets({ deckId: 1 });
  const params = () => {
    const v = view();
    return v.presets.find((p) => p.id === v.assigned)!.settings.fsrsParams6;
  };
  const defaults = core.invoke<{ defaults: { config: { fsrsParams6: number[] } } }>(
    "GetDeckConfigsForUpdate",
    { did: 1 },
  ).defaults.config.fsrsParams6;
  for (const invalid of [
    [1],
    Array(20).fill(1),
    [...defaults.slice(1), NaN],
    [...defaults.slice(1), Infinity],
    [...defaults.slice(1), 1e100],
  ]) {
    const v = view();
    assert.throws(
      () =>
        api.saveDeckPreset({
          ticket: v.ticket,
          presetId: v.assigned,
          changes: { fsrsParams6: invalid },
        }),
      /Check/,
    );
    assert.deepEqual(params(), []);
  }
  for (const length of [17, 19, 21]) {
    const values = defaults.slice(0, length);
    values[0] += 0.05;
    const before = params();
    const v = view();
    const input = {
      ticket: v.ticket,
      presetId: v.assigned,
      changes: { fsrsParams6: values },
      fsrs: true,
    };
    api.saveDeckPreset(input);
    const saved = params();
    assert.deepEqual(saved.map(Math.fround), values.map(Math.fround));
    const undo = core.invoke("GetUndoStatus");
    api.saveDeckPreset(input);
    assert.deepEqual(core.invoke("GetUndoStatus"), undo);
    core.invoke("Undo");
    assert.deepEqual(params(), before);
    core.invoke("Redo");
    assert.deepEqual(params(), saved);
  }
  const saved = params();
  core.close();
  core = openCollection(path);
  api = presetCommands(core);
  assert.deepEqual(params(), saved);
  const v = view();
  assert.throws(
    () =>
      api.saveDeckPreset({
        ticket: v.ticket,
        presetId: v.assigned,
        changes: { fsrsParams6: [] },
        optimizationId: "a".repeat(32),
      }),
    /Check/,
  );
  api.saveDeckPreset({ ticket: v.ticket, presetId: v.assigned, changes: { fsrsParams6: [] } });
  assert.deepEqual(params(), []);
  core.invoke("Undo");
  assert.deepEqual(params(), saved);
});
