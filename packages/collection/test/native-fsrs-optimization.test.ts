import { seedHistory } from "./fsrs-history.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openCollection } from "@orbit/anki-core";
import { presetCommands } from "../src/native/decks/presets.ts";
import { startWorkspaceEngine } from "../src/native/engine.ts";

test("fit a preset on eligible reviews, stage its weights, and save exactly once", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-fsrs-fit-"));
  const path = join(dir, "collection.anki2");
  let core = openCollection(path, { create: true });
  t.after(async () => {
    core.close();
    await rm(dir, { recursive: true, force: true });
  });
  const api = presetCommands(core);
  const current = () =>
    core.invoke<{
      allConfig: { config: { id: string; config: { fsrsParams6: number[] } } }[];
      defaults: { config: { fsrsParams6: number[] } };
    }>("GetDeckConfigsForUpdate", { did: 1 });
  const source = current();
  const config = source.allConfig[0].config;
  config.config.fsrsParams6 = [...source.defaults.config.fsrsParams6];
  config.config.fsrsParams6[2] = 0.01;
  core.invoke("UpdateDeckConfigs", { targetDeckId: 1, configs: [config], fsrs: true });
  const weights = () => current().allConfig[0].config.config.fsrsParams6;
  const previous = weights();
  const view = api.deckPresets({ deckId: 1 });
  const input = {
    ticket: view.ticket,
    presetId: view.assigned,
    job: randomUUID().replaceAll("-", ""),
    relearnSteps: [10],
  };
  const empty = await api.optimizeDeckPreset(input);
  assert.equal(empty.items, 0);
  assert.equal(empty.optimizationId, undefined);
  await assert.rejects(api.evaluateDeckPreset(input), /Insufficient review history/);
  seedHistory(core);
  const undoBeforeScore = core.invoke("GetUndoStatus");
  const { saved: savedScore } = await api.evaluateDeckPreset(input);
  assert.deepEqual(
    savedScore,
    core.invoke("EvaluateParamsLegacy", {
      search: 'preset:"Default" -is:suspended',
      ignoreRevlogsBeforeMs: 0,
      params: previous,
    }),
  );
  assert.ok(Number.isFinite(savedScore.logLoss) && Number.isFinite(savedScore.rmseBins));
  assert.deepEqual(core.invoke("GetUndoStatus"), undoBeforeScore);
  const signal = new AbortController();
  const stopped = api.optimizeDeckPreset(input, signal.signal);
  signal.abort(Error("Optimization stopped."));
  await assert.rejects(stopped, /stopped/);
  const result = await api.optimizeDeckPreset(input);
  assert.equal(result.items, 28);
  assert.ok(result.optimizationId);
  const comparison = await api.evaluateDeckPreset({
    ...input,
    optimizationId: result.optimizationId,
  });
  assert.deepEqual(comparison.saved, savedScore);
  assert.ok(comparison.staged);
  assert.notDeepEqual(comparison.staged, savedScore);
  await assert.rejects(
    api.evaluateDeckPreset({
      ...input,
      ticket: api.deckPresets({ deckId: 1 }).ticket,
      optimizationId: result.optimizationId,
    }),
    /Optimize again/,
  );
  assert.deepEqual(weights(), previous);
  const save = {
    ticket: input.ticket,
    presetId: input.presetId,
    optimizationId: result.optimizationId,
    changes: {},
  };
  assert.throws(
    () => api.saveDeckPreset({ ...save, fsrsHealthCheck: !view.fsrsHealthCheck }),
    /Optimize again/,
  );
  assert.throws(
    () => api.saveDeckPreset({ ...save, ticket: api.deckPresets({ deckId: 1 }).ticket }),
    /Optimize again/,
  );
  assert.throws(
    () => api.saveDeckPreset({ ...save, changes: { relearnSteps: [5, 10] } }),
    /Optimize again/,
  );
  assert.throws(
    () => api.saveDeckPreset({ ...save, changes: { paramSearch: "cid:0" } }),
    /Optimize again/,
  );
  assert.throws(
    () => api.saveDeckPreset({ ...save, changes: { ignoreRevlogsBeforeDate: "2024-01-01" } }),
    /Optimize again/,
  );
  api.saveDeckPreset(save);
  const updated = weights();
  assert.notDeepEqual(updated, previous);
  assert.equal(updated.length, 21);
  assert.deepEqual(
    (await api.evaluateDeckPreset({ ...input, ticket: api.deckPresets({ deckId: 1 }).ticket }))
      .saved,
    comparison.staged,
  );
  const undo = core.invoke("GetUndoStatus");
  api.saveDeckPreset(save);
  assert.deepEqual(core.invoke("GetUndoStatus"), undo);
  core.close();
  core = openCollection(path);
  assert.deepEqual(weights(), updated);
});

test("the worker can stop a queued or active optimizer and continue serving the collection", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-fsrs-stop-"));
  const databasePath = join(dir, "collection.anki2");
  {
    using core = openCollection(databasePath, { create: true });
    seedHistory(core);
  }
  const engine = startWorkspaceEngine({
    databasePath,
    profile: "Test",
    create: true,
  });
  t.after(async () => {
    engine.close();
    await engine.closed;
    await rm(dir, { recursive: true, force: true });
  });
  const view = await engine.call("deckPresets", { deckId: 1 });
  const job = randomUUID().replaceAll("-", "");
  const fit = engine.call("optimizeDeckPreset", {
    job,
    ticket: view.ticket,
    presetId: view.assigned,
    relearnSteps: [10],
  });
  await Promise.all([
    assert.rejects(fit, /stopped/),
    engine.call("cancelPresetOptimization", { job }),
  ]);
  const scoreJob = randomUUID().replaceAll("-", "");
  const score = engine.call("evaluateDeckPreset", {
    job: scoreJob,
    ticket: view.ticket,
    presetId: view.assigned,
  });
  await Promise.all([
    assert.rejects(score, /Evaluation stopped/),
    engine.call("cancelPresetOptimization", { job: scoreJob }),
  ]);
  assert.equal((await engine.call("deckPresets", { deckId: 1 })).assigned, view.assigned);
});

test("saved search and cutoff change eligible training history without removing reviews", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-fsrs-scope-fit-"));
  using core = openCollection(join(dir, "collection.anki2"), { create: true });
  t.after(() => rm(dir, { recursive: true, force: true }));
  seedHistory(core);
  const api = presetCommands(core);
  const save = (changes: { paramSearch?: string; ignoreRevlogsBeforeDate?: string }) => {
    const v = api.deckPresets({ deckId: 1 });
    api.saveDeckPreset({ ticket: v.ticket, presetId: v.assigned, changes, fsrs: true });
  };
  const fit = () => {
    const v = api.deckPresets({ deckId: 1 });
    return api.optimizeDeckPreset({
      ticket: v.ticket,
      presetId: v.assigned,
      job: randomUUID().replaceAll("-", ""),
      relearnSteps: [10],
    });
  };
  const history = core.query("SELECT * FROM revlog");
  save({ paramSearch: "cid:0" });
  assert.equal((await fit()).items, 0);
  save({ paramSearch: "", ignoreRevlogsBeforeDate: new Date().toISOString().slice(0, 10) });
  assert.equal((await fit()).items, 0);
  save({ paramSearch: "   ", ignoreRevlogsBeforeDate: "" });
  assert.equal((await fit()).items, 28);
  assert.deepEqual(core.query("SELECT * FROM revlog"), history);
});
