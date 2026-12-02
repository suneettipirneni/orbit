import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCollection } from "@orbit/anki-core";
import { presetCommands } from "../src/native/decks/presets.ts";

test("retention workload uses native costs without changing collection data", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-retention-workload-"));
  using core = openCollection(join(dir, "collection.anki2"), { create: true });
  t.after(() => rm(dir, { recursive: true, force: true }));
  const ntid = core
    .invoke<{ entries: { id: string; name: string }[] }>("GetNotetypeNames")
    .entries.find((n) => n.name === "Basic")!.id;
  const note = core.invoke<{ fields: string[] }>("NewNote", { ntid });
  note.fields = ["Question", "Answer"];
  core.invoke("AddNote", { note, deckId: 1 });
  const api = presetCommands(core);
  const source = api.deckPresets({ deckId: 1 });
  const input = { ticket: source.ticket, presetId: source.assigned, job: "a".repeat(32) };
  const snapshot = () =>
    JSON.stringify(
      ["cards", "notes", "revlog", "deck_config", "decks", "col"].map((table) =>
        core.query(`select * from ${table}`),
      ),
    );
  const before = snapshot();
  const result = await api.presetRetentionWorkload(input);
  assert.equal(Object.keys(result.costs).length, 30);
  assert.ok(Object.values(result.costs).every((cost) => Number.isFinite(cost) && cost > 0));
  assert.ok(result.costs["99"] > result.costs["90"]);
  assert.equal(snapshot(), before);
  const params = source.presets.find((p) => p.id === source.assigned)!.settings.fsrsParams6;
  const draft = await api.presetRetentionWorkload({ ...input, parameters: params });
  assert.deepEqual(draft, result);
  await assert.rejects(api.presetRetentionWorkload({ ...input, parameters: [1] }), /Check/);
  await assert.rejects(
    api.presetRetentionWorkload({ ...input, optimizationId: "b".repeat(32) }),
    /Optimize again/,
  );
  const abort = new AbortController();
  abort.abort(Error("cancelled"));
  await assert.rejects(api.presetRetentionWorkload(input, abort.signal), /cancelled/);
  const runningAbort = new AbortController();
  const running = api.presetRetentionWorkload(input, runningAbort.signal);
  runningAbort.abort(Error("cancelled during estimate"));
  await assert.rejects(running, /cancelled during estimate/);
  assert.equal(snapshot(), before);
  core.query("update cards set queue=-1");
  await assert.rejects(api.presetRetentionWorkload(input), /unavailable/);
  api.saveDeckPreset({
    ticket: source.ticket,
    presetId: source.assigned,
    changes: { learnSteps: [2] },
  });
  await assert.rejects(api.presetRetentionWorkload(input), /changed/);
});
