import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openCollection } from "@orbit/anki-core";
import { presetCommands } from "../src/native/decks/presets.ts";

test("historical retention validates native fractions, restores with undo and persists", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "orbit-historical-retention-"));
  const path = join(directory, "collection.anki2");
  let core = openCollection(path, { create: true });
  t.after(async () => {
    core.close();
    await rm(directory, { recursive: true, force: true });
  });
  let api = presetCommands(core);
  const view = () => api.deckPresets({ deckId: 1 });
  const selected = () => {
    const v = view();
    return v.presets.find((p) => p.id === v.assigned)!;
  };
  const initial = selected();
  for (const historicalRetention of [0.5, 0.69, 0.98, 1, NaN, Infinity]) {
    const v = view();
    assert.throws(
      () =>
        api.saveDeckPreset({
          ticket: v.ticket,
          presetId: v.assigned,
          changes: { historicalRetention },
        }),
      /Check/,
    );
    assert.deepEqual(selected(), initial);
  }
  for (const historicalRetention of [0.7, 0.97, 0.875]) {
    const before = selected();
    const v = view();
    const input = { ticket: v.ticket, presetId: v.assigned, changes: { historicalRetention } };
    api.saveDeckPreset(input);
    assert.equal(selected().settings.historicalRetention, historicalRetention);
    assert.equal(selected().retentionPercent, initial.retentionPercent);
    const status = core.invoke("GetUndoStatus");
    api.saveDeckPreset(input);
    assert.deepEqual(core.invoke("GetUndoStatus"), status);
    core.invoke("Undo");
    assert.deepEqual(selected(), before);
    core.invoke("Redo");
    assert.equal(selected().settings.historicalRetention, historicalRetention);
  }
  core.close();
  core = openCollection(path);
  api = presetCommands(core);
  assert.equal(selected().settings.historicalRetention, 0.875);
});
