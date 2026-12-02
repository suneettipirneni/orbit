import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm, readdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openCollection } from "@orbit/anki-core";
import {
  simulateDeck,
  estimateRetention,
  type SimulationOptions,
} from "../src/native/decks/fsrs-simulation.ts";

const options: SimulationOptions = {
  deckId: 1,
  days: 30,
  additionalCards: 20,
  newPerDay: 2,
  reviewsPerDay: 50,
  retentionPercent: 90,
  includeExisting: false,
};

test("retention optimizer varies supplied-card targets instead of returning a flat objective", async () => {
  const folder = await mkdtemp(join(tmpdir(), "orbit-retention-objective-"));
  try {
    using core = openCollection(join(folder, "collection.anki2"), { create: true });
    const scenario = {
      ...options,
      days: 365,
      additionalCards: 200,
      newPerDay: 10,
      reviewsPerDay: 200,
    };
    const { retentionPercent } = await estimateRetention(core, scenario);
    const workload = async (retentionPercent: number) => {
      const forecast = await simulateDeck(core, { ...scenario, retentionPercent });
      return (
        forecast.dailyTimeCost.reduce((sum, value) => sum + value, 0) /
        forecast.accumulatedKnowledgeAcquisition.at(-1)!
      );
    };
    const candidates = [];
    for (const value of [70, 75, 80, 85, 90, 95]) candidates.push(await workload(value));
    // The optimizer averages seeded runs; the public forecast uses one seed.
    // Allow sampling noise, but reject the old flat-objective result (93.67%),
    // which cost roughly twice the best candidate for this fixture.
    assert.ok(retentionPercent >= 70 && retentionPercent < 90, String(retentionPercent));
    const cost = await workload(retentionPercent);
    assert.ok(
      cost <= Math.min(...candidates) * 1.2,
      JSON.stringify({ retentionPercent, cost, candidates }),
    );
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("native FSRS simulation returns daily forecasts without changing the source collection", async () => {
  const folder = await mkdtemp(join(tmpdir(), "orbit-fsrs-simulation-test-"));
  try {
    using core = openCollection(join(folder, "collection.anki2"), { create: true });
    const ntid = core
      .invoke<{ entries: { id: string; name: string }[] }>("GetNotetypeNames")
      .entries.find((n) => n.name === "Basic")!.id;
    const note = core.invoke<{ fields: string[] }>("NewNote", { ntid });
    note.fields = ["Question", "Answer"];
    core.invoke("AddNote", { note, deckId: 1 });
    // Classic review card with no FSRS memory state: the simulator needs to infer it.
    core.query("UPDATE cards SET type=2, queue=2, ivl=10, factor=2500, reps=5, due=0");
    const snapshot = () =>
      JSON.stringify(
        ["cards", "notes", "revlog", "deck_config", "decks", "col"].map((table) =>
          core.query(`SELECT * FROM ${table}`),
        ),
      );
    const before = snapshot();
    const dirs = await readdir(tmpdir());
    const forecast = await simulateDeck(core, { ...options, includeExisting: true });
    for (const values of Object.values(forecast) as number[][]) {
      assert.equal(values.length, options.days);
      assert.ok(values.every((n) => Number.isFinite(n) && n >= 0));
    }
    assert.equal(
      forecast.dailyNewCount.reduce((a, b) => a + b, 0),
      20,
    );
    assert.ok(forecast.dailyReviewCount.some((n) => n > 0));
    const estimate = await estimateRetention(core, { ...options, includeExisting: true });
    assert.ok(estimate.retentionPercent >= 70 && estimate.retentionPercent <= 95);
    assert.equal(snapshot(), before, "Retention estimation must preserve the live collection");
    await assert.rejects(
      simulateDeck(core, { ...options, additionalCards: 0 }),
      /no cards to simulate/,
    );
    assert.equal(
      snapshot(),
      before,
      "A forecast must not mutate cards, notes, history or settings",
    );
    assert.deepEqual(
      (await readdir(tmpdir())).filter(
        (name) => name.startsWith("orbit-fsrs-simulation-") && !dirs.includes(name),
      ),
      [],
    );
    const paused = await simulateDeck(core, {
      ...options,
      includeExisting: true,
      newPerDay: 0,
      reviewsPerDay: 0,
    });
    assert.ok(paused.dailyNewCount.every((n) => n === 0));
    assert.ok(paused.dailyReviewCount.every((n) => n === 0));
    assert.equal(snapshot(), before);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("invalid and cancelled simulation requests do not start native work", async () => {
  const folder = await mkdtemp(join(tmpdir(), "orbit-fsrs-validation-"));
  try {
    using core = openCollection(join(folder, "collection.anki2"), { create: true });
    for (const changes of [
      { days: 0 },
      { days: 3651 },
      { additionalCards: -1 },
      { newPerDay: NaN },
      { retentionPercent: 100 },
    ]) {
      await assert.rejects(simulateDeck(core, { ...options, ...changes }), /Check the simulation/);
      await assert.rejects(
        estimateRetention(core, { ...options, ...changes }),
        /Check the simulation/,
      );
    }
    const controller = new AbortController();
    controller.abort(Error("Stopped by user"));
    await assert.rejects(simulateDeck(core, options, controller.signal), /Stopped by user/);
    await assert.rejects(estimateRetention(core, options, controller.signal), /Stopped by user/);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("simulation jobs enforce preset freshness and release worker ownership after cancellation", async (t) => {
  const { startWorkspaceEngine } = await import("../src/native/engine.ts");
  const { randomUUID } = await import("node:crypto");
  const folder = await mkdtemp(join(tmpdir(), "orbit-simulation-worker-"));
  const engine = startWorkspaceEngine({
    databasePath: join(folder, "collection.anki2"),
    profile: "Test",
    create: true,
  });
  t.after(async () => {
    engine.close();
    await engine.closed;
    await rm(folder, { recursive: true, force: true });
  });
  const view = await engine.call("deckPresets", { deckId: 1 });
  const input = {
    ...options,
    ticket: view.ticket,
    presetId: view.assigned,
    job: randomUUID().replaceAll("-", ""),
  };
  const stopped = engine.call("simulateDeckPreset", input);
  await Promise.all([
    assert.rejects(stopped, /Simulation stopped/),
    engine.call("cancelPresetOptimization", { job: input.job }),
  ]);
  const forecast = await engine.call("simulateDeckPreset", {
    ...input,
    job: randomUUID().replaceAll("-", ""),
  });
  assert.equal(
    forecast.dailyNewCount.reduce((a, b) => a + b, 0),
    20,
  );
  const retentionJob = { ...input, job: randomUUID().replaceAll("-", "") };
  const estimating = engine.call("estimatePresetRetention", retentionJob);
  await Promise.all([
    assert.rejects(estimating, /Simulation stopped/),
    engine.call("cancelPresetOptimization", { job: retentionJob.job }),
  ]);
  const estimate = await engine.call("estimatePresetRetention", {
    ...input,
    job: randomUUID().replaceAll("-", ""),
  });
  assert.ok(estimate.retentionPercent >= 70 && estimate.retentionPercent <= 95);
  await engine.call("saveDeckPreset", {
    ticket: view.ticket,
    presetId: view.assigned,
    changes: { maximumReviewInterval: 30 },
  });
  await assert.rejects(
    engine.call("simulateDeckPreset", { ...input, job: randomUUID().replaceAll("-", "") }),
    /changed/,
  );
  await assert.rejects(
    engine.call("estimatePresetRetention", { ...input, job: randomUUID().replaceAll("-", "") }),
    /changed/,
  );
  const fresh = await engine.call("deckPresets", { deckId: 1 });
  const recovered = await engine.call("simulateDeckPreset", {
    ...input,
    ticket: fresh.ticket,
    job: randomUUID().replaceAll("-", ""),
  });
  assert.equal(recovered.dailyReviewCount.length, 30);
});
