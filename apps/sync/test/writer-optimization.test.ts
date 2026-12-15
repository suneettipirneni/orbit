import assert from "node:assert/strict";
import test from "node:test";
import { batchOptimizationCommands } from "../../../packages/collection/src/native/decks/batch-optimization.ts";
import { seedHistory } from "../../../packages/collection/test/fsrs-history.ts";
import { checkReplicas } from "./deck-fixture.ts";
import { fixture } from "./fixture.ts";
import { auditPair } from "./writers/audit.ts";
import { assertSameRows, snapshot } from "./writers/snapshot.ts";

test("fitting FSRS weights is private until applied, then undo and redo replay without new grades", async (t) => {
  const { owner, peer, db, audit } = await auditPair(fixture(t));
  const { allConfig, defaults } = db.invoke<{
    allConfig: { config: { config: { fsrsParams6: number[] } } }[];
    defaults: { config: { fsrsParams6: number[] } };
  }>("GetDeckConfigsForUpdate", { did: 1 });
  const selected = allConfig[0].config;
  // Start far from the default weights, so the test exercises a real
  // parameter change even when a fit falls back to those defaults.
  selected.config.fsrsParams6 = [...defaults.config.fsrsParams6];
  selected.config.fsrsParams6[2] = 0.01;
  db.invoke("UpdateDeckConfigs", { targetDeckId: 1, configs: [selected], fsrs: true });
  seedHistory(db);
  await checkReplicas([owner, peer], 0);

  const api = batchOptimizationCommands(db);
  const before = snapshot(db);
  const dates = () => peer.db.query("SELECT id,due,ivl FROM cards ORDER BY id");
  const schedule = dates();
  const result = await api.optimizeAllPresets({ deckId: 1 });
  assert.equal(result.rows[0].status, "optimized");
  assert.equal(result.rows[0].items, 28);
  assertSameRows(before, snapshot(db));
  assert.equal(owner.status().pending, 0);

  // Applying fitted weights is separate from rescheduling. The phone
  // needs the parameters for future grades and keeps its current dates.
  const save = () => api.applyPresetBatch({ ticket: result.ticket });
  const keys = await audit(save);
  assert(keys.includes("deck_config:[1]"));
  assert(!keys.some((key) => key.startsWith("revlog:")));
  assert.deepEqual(dates(), schedule);
  const saved = snapshot(peer.db);
  save();
  assert.equal(owner.status().pending, 0);
  await audit(() => db.invoke("Undo"));
  assertSameRows(before, snapshot(peer.db));
  await audit(() => db.invoke("Redo"));
  assertSameRows(saved, snapshot(peer.db));
});
