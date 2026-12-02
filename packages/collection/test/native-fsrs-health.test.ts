import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { openCollection } from "@orbit/anki-core";
import { validPresetChange } from "@orbit/contracts";
import { presetCommands } from "../src/native/decks/presets.ts";

test("optimizer health check is global, persisted, undoable and consumed by native training", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-fsrs-health-"));
  const path = join(dir, "collection.anki2");
  let core = openCollection(path, { create: true });
  t.after(async () => {
    core.close();
    await rm(dir, { recursive: true, force: true });
  });
  const deck = core.invoke<{ name: string }>("NewDeck");
  deck.name = "Other";
  const other = Number(core.invoke<{ id: string }>("AddDeck", deck).id);
  let api = presetCommands(core);
  const view = (deckId = 1) => api.deckPresets({ deckId });
  const initial = view();
  api.saveDeckPreset({
    ticket: initial.ticket,
    presetId: initial.assigned,
    changes: {},
    fsrsHealthCheck: false,
  });
  const first = view();
  assert.equal(first.fsrsHealthCheck, false);
  const stale = view(other);
  const change = {
    ticket: first.ticket,
    presetId: first.assigned,
    changes: {},
    fsrsHealthCheck: true,
  };
  assert.equal(validPresetChange({ ...change, fsrsHealthCheck: "true" }), false);
  api.saveDeckPreset(change);
  assert.equal(view(other).fsrsHealthCheck, true);
  const history = core.invoke("GetUndoStatus");
  api.saveDeckPreset(change);
  assert.deepEqual(core.invoke("GetUndoStatus"), history);
  assert.throws(
    () => api.saveDeckPreset({ ...change, ticket: stale.ticket, fsrsHealthCheck: false }),
    /changed/,
  );
  await assert.rejects(
    api.optimizeDeckPreset({
      ticket: stale.ticket,
      presetId: stale.assigned,
      job: randomUUID().replaceAll("-", ""),
      relearnSteps: [],
    }),
    /changed/,
  );
  core.invoke("Undo");
  assert.equal(view(other).fsrsHealthCheck, false);
  core.invoke("Redo");
  assert.equal(view().fsrsHealthCheck, true);
  core.close();
  core = openCollection(path);
  api = presetCommands(core);
  assert.equal(view(other).fsrsHealthCheck, true);
  const spy = t.mock.method(core, "invokeAsync");
  async function optimize() {
    const current = view();
    await api.optimizeDeckPreset({
      ticket: current.ticket,
      presetId: current.assigned,
      job: randomUUID().replaceAll("-", ""),
      relearnSteps: [],
    });
    const call = spy.mock.calls.at(-1)!;
    assert.equal(call.arguments[0], "ComputeFsrsParams");
    return (call.arguments[1] as { healthCheck: boolean }).healthCheck;
  }
  assert.equal(await optimize(), true);
  const current = view();
  api.saveDeckPreset({
    ticket: current.ticket,
    presetId: current.assigned,
    changes: {},
    fsrsHealthCheck: false,
  });
  assert.equal(await optimize(), false);
  spy.mock.restore();
});
