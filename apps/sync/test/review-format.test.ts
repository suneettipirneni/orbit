import assert from "node:assert/strict";
import { openFixture, sealFixture } from "./packet-fixture.ts";
import test from "node:test";
import { answer } from "./fixture.ts";
import { devices } from "./three-devices.ts";

// Recreate the previous encrypted format using the same real scheduler
// rows. A fresh nonce keeps each test submission a separate operation.
function replayPacket(key: string, packet: { id: string; body: string }, marker: string) {
  const header = packet.body.slice(0, 40 + 56);
  assert.equal(header.slice(32, 40), "00000001");
  const text = openFixture(key, packet, header);
  assert(text.startsWith("R["));
  return sealFixture(key, header, marker + text.slice(1));
}

test("unmarked historical grades replay unchanged and unknown formats stop before commit", async (t) => {
  const { a, b, c, at, ids, key } = await devices(t);
  answer(a.db, ids[0], "GOOD", at, 1200);
  answer(b.db, ids[1], "EASY", at, 1300);
  const first = a.pending().packets[0];
  const second = b.pending().packets[0];
  c.apply(1, replayPacket(key, first, ""));
  const before = c.status();
  const unknown = replayPacket(key, second, "Z");
  assert.throws(() => c.apply(2, unknown));
  assert.deepEqual(c.status(), before);
  // Old replicas retained the collision as a conflict. A new device
  // joining that log must reach the same history, even after upgrade.
  c.apply(2, replayPacket(key, second, ""));
  assert.deepEqual(c.status(), { cursor: 2, pending: 0, conflicts: 1 });
  assert.deepEqual(c.db.query("SELECT id,cid,time FROM revlog"), [[at, ids[0], 1200]]);
});
