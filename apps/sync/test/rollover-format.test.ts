import assert from "node:assert/strict";
import test from "node:test";
import { setConfig } from "../../../packages/collection/src/native/config.ts";
import { openFixture, sealFixture } from "./packet-fixture.ts";
import { devices } from "./three-devices.ts";
import { checkReplicas } from "./deck-fixture.ts";

test("a valid schedule claim cannot disguise another edit as a day change", async (t) => {
  const { a, b, key, ids } = await devices(t);
  a.db.invoke("BuryOrSuspendCards", { cardIds: [ids[0]], mode: "BURY_USER" });
  await checkReplicas([a, b], 0);
  setConfig(a.db, "lastUnburied", 999999);
  a.db.invoke("SchedTimingToday");
  const [packet] = a.pending().packets;
  // Keep the genuine schedule key and parent. Re-seal each modified
  // payload as a paired writer would, so only the semantic check can
  // detect the difference after authentication succeeds.
  const header = packet.body.slice(0, 40 + 56);
  const text = openFixture(key, packet, header);
  const before = b.status();
  for (const [column, value] of [
    [7, -1], // suspend instead of restore
    [7, 2], // wrong queue for a new card
    [8, 99999], // change the due date
    [11, 1], // count a repetition
  ] as const) {
    const changes = JSON.parse(text);
    changes[0].after[column] = value;
    const invalid = sealFixture(key, header, JSON.stringify(changes));
    assert.throws(() => b.apply(2, invalid));
    await assert.rejects(b.applyCooperatively(2, invalid), /Unable to verify/);
    assert.deepEqual(b.status(), before);
  }
  assert.throws(() => b.apply(2, { ...packet, verdict: "rebased" }));
  assert.deepEqual(b.status(), before);
  await checkReplicas([a, b], 0);
  assert.deepEqual(b.db.query("SELECT queue,reps FROM cards WHERE id=?", [ids[0]]), [[0, 0]]);
});
