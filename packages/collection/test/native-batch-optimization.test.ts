import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCollection } from "@orbit/anki-core";
import { batchOptimizationCommands } from "../src/native/decks/batch-optimization.ts";

test("batch optimization requires FSRS, stages empty history without writes and honors cancellation", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "orbit-batch-fit-"));
  const core = openCollection(join(directory, "collection.anki2"), { create: true });
  t.after(async () => {
    core.close();
    await rm(directory, { recursive: true, force: true });
  });
  const api = batchOptimizationCommands(core);
  await assert.rejects(api.optimizeAllPresets({ deckId: 1 }), /Enable FSRS/);
  const source = core.invoke<{ allConfig: { config: object }[] }>("GetDeckConfigsForUpdate", {
    did: 1,
  });
  core.invoke("UpdateDeckConfigs", {
    targetDeckId: 1,
    configs: [source.allConfig[0].config],
    fsrs: true,
  });
  core.invoke("SetConfigJson", {
    key: "lastFsrsOptimize",
    valueJson: Buffer.from("123").toString("base64"),
    undoable: true,
  });
  const date = () => core.invoke("GetConfigJson", { val: "lastFsrsOptimize" });
  const previousDate = date();
  const before = core.invoke("GetUndoStatus");
  const result = await api.optimizeAllPresets({ deckId: 1 });
  assert.equal(result.rows[0].status, "no-history");
  assert.equal(result.rows[0].items, 0);
  assert.deepEqual(core.invoke("GetUndoStatus"), before);
  assert.deepEqual(date(), previousDate);
  api.applyPresetBatch({ ticket: result.ticket });
  const appliedDate = date();
  assert.notDeepEqual(appliedDate, previousDate);
  const appliedUndo = core.invoke("GetUndoStatus");
  api.applyPresetBatch({ ticket: result.ticket });
  assert.deepEqual(core.invoke("GetUndoStatus"), appliedUndo);
  core.invoke("Undo");
  assert.deepEqual(date(), previousDate);
  core.invoke("Redo");
  assert.deepEqual(date(), appliedDate);
  const controller = new AbortController();
  controller.abort(Error("Stopped"));
  await assert.rejects(api.optimizeAllPresets({ deckId: 1 }, controller.signal), /Stopped/);
  const stale = await api.optimizeAllPresets({ deckId: 1 });
  core.invoke("SetConfigString", { key: "CARD_STATE_CUSTOMIZER", value: "// changed" });
  assert.throws(() => api.applyPresetBatch({ ticket: stale.ticket }), /changed/);
  assert.throws(() => api.applyPresetBatch({ ticket: "invalid" }), /Reopen/);
});

test("batch fitting stages real weights, applies once and preserves deck assignment through undo", async (t) => {
  const { seedHistory } = await import("./fsrs-history.ts");
  const directory = await mkdtemp(join(tmpdir(), "orbit-batch-history-"));
  const path = join(directory, "collection.anki2");
  let core = openCollection(path, { create: true });
  t.after(async () => {
    core.close();
    await rm(directory, { recursive: true, force: true });
  });
  type Source = {
    currentDeck: { configId: string };
    allConfig: { config: { id: string; name: string; config: { fsrsParams6: number[] } } }[];
    defaults: { config: { fsrsParams6: number[] } };
  };
  const read = () => core.invoke<Source>("GetDeckConfigsForUpdate", { did: 1 });
  const source = read();
  const selected = source.allConfig[0].config;
  selected.config.fsrsParams6 = [...source.defaults.config.fsrsParams6];
  selected.config.fsrsParams6[2] = 0.01;
  const unused = { ...selected, id: "0", name: "Unused preset" };
  core.invoke("UpdateDeckConfigs", { targetDeckId: 1, configs: [unused, selected], fsrs: true });
  seedHistory(core);
  core.invoke("SetConfigJson", {
    key: "lastFsrsOptimize",
    valueJson: Buffer.from("123").toString("base64"),
    undoable: true,
  });
  const date = () => core.invoke("GetConfigJson", { val: "lastFsrsOptimize" });
  const previousDate = date();
  const before = read();
  const api = batchOptimizationCommands(core);
  const fit = await api.optimizeAllPresets({ deckId: 1 });
  assert.equal(fit.rows.find((row) => row.name === "Default")!.status, "optimized");
  assert.equal(fit.rows.find((row) => row.name === "Default")!.items, 28);
  assert.equal(fit.rows.find((row) => row.name === "Unused preset")!.status, "no-history");
  assert.deepEqual(read(), before, "Fitting must not save settings");
  const due = core.query("SELECT id,due,ivl FROM cards ORDER BY id");
  api.applyPresetBatch({ ticket: fit.ticket });
  const saved = read();
  const savedDate = date();
  assert.notDeepEqual(savedDate, previousDate);
  assert.equal(saved.currentDeck.configId, before.currentDeck.configId);
  assert.notDeepEqual(
    saved.allConfig.find((entry) => entry.config.id === selected.id)!.config.config.fsrsParams6,
    selected.config.fsrsParams6,
  );
  assert.deepEqual(
    core.query("SELECT id,due,ivl FROM cards ORDER BY id"),
    due,
    "Applying parameters must not reschedule existing cards",
  );
  const history = core.invoke("GetUndoStatus");
  api.applyPresetBatch({ ticket: fit.ticket });
  assert.deepEqual(core.invoke("GetUndoStatus"), history);
  core.invoke("Undo");
  assert.deepEqual(read(), before);
  assert.deepEqual(date(), previousDate);
  core.invoke("Redo");
  assert.deepEqual(read(), saved);
  assert.deepEqual(date(), savedDate);
  core.close();
  core = openCollection(path);
  assert.deepEqual(read(), saved);
  assert.deepEqual(date(), savedDate);
});

test("batch worker jobs can be canceled and retried without saving partial results", async (t) => {
  const { startWorkspaceEngine } = await import("../src/native/engine.ts");
  const { randomUUID } = await import("node:crypto");
  const directory = await mkdtemp(join(tmpdir(), "orbit-batch-worker-"));
  const databasePath = join(directory, "collection.anki2");
  {
    using core = openCollection(databasePath, { create: true });
    const source = core.invoke<{ allConfig: { config: object }[] }>("GetDeckConfigsForUpdate", {
      did: 1,
    });
    core.invoke("UpdateDeckConfigs", {
      targetDeckId: 1,
      configs: [source.allConfig[0].config],
      fsrs: true,
    });
  }
  const engine = startWorkspaceEngine({ databasePath, profile: "Test" });
  t.after(async () => {
    engine.close();
    await engine.closed;
    await rm(directory, { recursive: true, force: true });
  });
  const before = await engine.call("deckPresets", { deckId: 1 });
  const job = randomUUID().replaceAll("-", "");
  const pending = engine.call("optimizeAllPresets", { deckId: 1, job });
  await Promise.all([
    assert.rejects(pending, /stopped/),
    engine.call("cancelPresetOptimization", { job }),
  ]);
  const result = await engine.call("optimizeAllPresets", {
    deckId: 1,
    job: randomUUID().replaceAll("-", ""),
  });
  assert.equal(result.rows[0].status, "no-history");
  await engine.call("applyPresetBatch", { ticket: result.ticket });
  const after = await engine.call("deckPresets", { deckId: 1 });
  assert.deepEqual(after.presets, before.presets);
});

test("batch respects each saved training scope and preserves failed presets", async (t) => {
  const { seedHistory } = await import("./fsrs-history.ts");
  const directory = await mkdtemp(join(tmpdir(), "orbit-batch-scopes-"));
  const core = openCollection(join(directory, "collection.anki2"), { create: true });
  t.after(async () => {
    core.close();
    await rm(directory, { recursive: true, force: true });
  });
  type Preset = {
    id: string;
    name: string;
    config: { fsrsParams6: number[]; paramSearch: string; ignoreRevlogsBeforeDate: string };
  };
  const read = () =>
    core.invoke<{ allConfig: { config: Preset }[]; defaults: Preset }>("GetDeckConfigsForUpdate", {
      did: 1,
    });
  const source = read();
  const selected = source.allConfig[0].config;
  selected.config.fsrsParams6 = [...source.defaults.config.fsrsParams6];
  selected.config.fsrsParams6[2] = 0.01;
  const preset = (name: string, paramSearch: string, ignoreRevlogsBeforeDate = "") => ({
    ...selected,
    id: "0",
    name,
    config: { ...selected.config, paramSearch, ignoreRevlogsBeforeDate },
  });
  core.invoke("UpdateDeckConfigs", {
    targetDeckId: 1,
    fsrs: true,
    configs: [
      preset("All history", "deck:Default"),
      preset("Missing tag", "tag:missing-training-tag"),
      preset("Future cutoff", "deck:Default", "2099-01-01"),
      preset("Invalid search", "("),
      selected,
    ],
  });
  seedHistory(core);
  const before = read();
  const api = batchOptimizationCommands(core);
  const result = await api.optimizeAllPresets({ deckId: 1 });
  const row = (name: string) => result.rows.find((row) => row.name === name)!;
  assert.equal(row("All history").items, 30, "Explicit saved search may include suspended cards");
  assert.equal(row("Default").items, 28, "Default scope excludes suspended cards");
  assert.equal(row("Missing tag").status, "no-history");
  assert.equal(row("Future cutoff").status, "no-history");
  assert.equal(row("Invalid search").status, "failed");
  assert.ok(row("Invalid search").error);
  api.applyPresetBatch({ ticket: result.ticket });
  const after = read();
  for (const name of ["Missing tag", "Future cutoff", "Invalid search"]) {
    assert.deepEqual(
      after.allConfig.find((entry) => entry.config.name === name),
      before.allConfig.find((entry) => entry.config.name === name),
    );
  }
  for (const name of ["Default", "All history"]) {
    assert.notDeepEqual(
      after.allConfig.find((entry) => entry.config.name === name)!.config.config.fsrsParams6,
      before.allConfig.find((entry) => entry.config.name === name)!.config.config.fsrsParams6,
    );
  }
});

test("batch matches Anki's full relearning-step count for long saved steps", async (t) => {
  const { seedHistory } = await import("./fsrs-history.ts");
  const directory = await mkdtemp(join(tmpdir(), "orbit-batch-steps-"));
  const core = openCollection(join(directory, "collection.anki2"), { create: true });
  t.after(async () => {
    core.close();
    await rm(directory, { recursive: true, force: true });
  });
  type Config = { id: string; config: { fsrsParams6: number[]; relearnSteps: number[] } };
  const read = () =>
    core.invoke<{ allConfig: { config: Config }[]; defaults: Config }>("GetDeckConfigsForUpdate", {
      did: 1,
    });
  const source = read(),
    config = source.allConfig[0].config;
  config.config.fsrsParams6 = [...source.defaults.config.fsrsParams6];
  config.config.fsrsParams6[2] = 0.01;
  config.config.relearnSteps = [10, 1440];
  core.invoke("UpdateDeckConfigs", { targetDeckId: 1, configs: [config], fsrs: true });
  seedHistory(core);
  const expected = core.invoke<{ params: number[] }>("ComputeFsrsParams", {
    search: 'preset:"Default" -is:suspended',
    currentParams: config.config.fsrsParams6,
    numOfRelearningSteps: 2,
    healthCheck: false,
  });
  const api = batchOptimizationCommands(core);
  const fit = await api.optimizeAllPresets({ deckId: 1 });
  api.applyPresetBatch({ ticket: fit.ticket });
  assert.deepEqual(read().allConfig[0].config.config.fsrsParams6, expected.params);
});

test("batch date and parameters roll back together when native validation fails", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "orbit-batch-rollback-"));
  const core = openCollection(join(directory, "collection.anki2"), { create: true });
  t.after(async () => {
    core.close();
    await rm(directory, { recursive: true, force: true });
  });
  const read = () =>
    core.invoke<{ allConfig: { config: { config: { fsrsParams6: number[] } } }[] }>(
      "GetDeckConfigsForUpdate",
      { did: 1 },
    );
  core.invoke("SetConfigJson", {
    key: "lastFsrsOptimize",
    valueJson: Buffer.from("123").toString("base64"),
    undoable: true,
  });
  const before = read();
  const beforeDate = core.invoke("GetConfigJson", { val: "lastFsrsOptimize" });
  const invalid = structuredClone(before.allConfig[0].config);
  invalid.config.fsrsParams6 = [1, 2];
  assert.throws(() =>
    core.invoke("UpdateDeckConfigs", {
      targetDeckId: 1,
      configs: [invalid],
      fsrs: true,
      recordFsrsOptimization: true,
    }),
  );
  assert.deepEqual(read(), before);
  assert.deepEqual(core.invoke("GetConfigJson", { val: "lastFsrsOptimize" }), beforeDate);
  // Anki clears undo history after a failed transaction; the failed write must
  // not leave an undo entry that could replay either the date or parameters.
  assert.equal(core.invoke<{ undo: string }>("GetUndoStatus").undo, "");
});
