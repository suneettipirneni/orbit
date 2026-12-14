import assert from "node:assert/strict";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import test from "node:test";
import { answer } from "./fixture.ts";
import { devices } from "./three-devices.ts";

// Recreate the previous encrypted format using the same real scheduler
// rows. A fresh nonce keeps each test submission a separate operation.
function replayPacket(key: string, packet: { id: string; body: string }, marker: string) {
  const secret = Buffer.from(key, "hex");
  const header = packet.body.slice(0, 40 + 56);
  assert.equal(header.slice(32, 40), "00000001");
  const aad = Buffer.from("Orbit/changes/v1/anki18" + header);
  const sealed = Buffer.from(packet.body.slice(header.length), "hex");
  const decoder = createDecipheriv("aes-256-gcm", secret, Buffer.from(packet.id, "hex"));
  decoder.setAAD(aad);
  decoder.setAuthTag(sealed.subarray(-16));
  const text = Buffer.concat([decoder.update(sealed.subarray(0, -16)), decoder.final()]).toString();
  assert(text.startsWith("R["));
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secret, nonce);
  cipher.setAAD(aad);
  const body =
    header +
    cipher.update(marker + text.slice(1), "utf8", "hex") +
    cipher.final("hex") +
    cipher.getAuthTag().toString("hex");
  return { id: nonce.toString("hex"), body, verdict: "accepted" as const };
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
