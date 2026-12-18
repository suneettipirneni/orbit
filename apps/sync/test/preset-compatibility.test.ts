import assert from "node:assert/strict";
import test from "node:test";
import { presetCommands } from "../../../packages/collection/src/native/decks/presets.ts";
import { assertLinked, sharedPreset } from "./preset-fixture.ts";
import { deckFixture } from "./deck-fixture.ts";
import { openFixture, sealFixture } from "./packet-fixture.ts";

// A queued v5 rename or assignment used the original conditional
// header with zero claims. Rebuild it from the real encrypted edit.
// Never change an operation ID and reuse its encryption nonce.
function unpack(key: string, packet: { id: string; body: string }) {
  const { body } = packet;
  const claims = parseInt(body.slice(32, 40), 16);
  const guards = parseInt(body.slice(40, 48), 16);
  const header = body.slice(0, 48 + guards * 58 + claims * 56);
  const data = openFixture(key, packet, header);
  assert(data.startsWith("L[]\n"));
  const legacy = sealFixture(
    key,
    Buffer.from("Orbit/writes/v1\0").toString("hex") + "00000000",
    data.slice(4),
  );
  return { header, data, legacy };
}

test("preset versions are opaque, verified against the encrypted edit and optional for the old log prefix", async (t) => {
  const { a, b, c, key } = await deckFixture(t);
  const presets = presetCommands(a.db);
  const { ticket, assigned } = presets.deckPresets({ deckId: 1 });
  const rename = "Private scheduling policy";
  presets.saveDeckPreset({ ticket, presetId: assigned, rename, changes: {} });
  const [packet] = a.pending().packets;
  const { header, data, legacy } = unpack(key, packet);
  assert(!Buffer.from(packet.body, "hex").includes(rename));
  const cursor = b.status().cursor;
  for (const invalid of [
    sealFixture(key, header.slice(0, 32) + "0000000000000000", data),
    sealFixture(key, header.slice(0, 48) + "0".repeat(32) + header.slice(-24), data),
    sealFixture(key, header.slice(0, -24) + "f".repeat(24), data),
  ]) {
    assert.throws(() => b.apply(cursor + 1, invalid));
    assert.equal(b.status().cursor, cursor);
  }
  b.apply(cursor + 1, { ...packet, verdict: "accepted" });
  c.apply(cursor + 1, legacy);
  assert.deepEqual(b.db.query("SELECT name FROM deck_config WHERE id=1"), [[rename]]);
  assert.deepEqual(
    b.db.query("SELECT * FROM deck_config"),
    c.db.query("SELECT * FROM deck_config"),
  );
});

for (const first of ["assignment", "removal"]) {
  test(`old offline assignment races a preset removal, ${first} first`, async (t) => {
    const { a, b, c, key, id, assign, custom, remove } = await sharedPreset(t);
    assign(b, id);
    const { legacy } = unpack(key, b.pending().packets[0]);
    remove(a);
    const deletion = { ...a.pending().packets[0], verdict: "accepted" as const };

    // Both versions can be accepted by the relay. The earlier phone
    // never declared its dependency. The reader can check the actual
    // reference once it has decrypted both edits in server order.
    for (const packet of first === "assignment" ? [legacy, deletion] : [deletion, legacy]) {
      c.apply(c.status().cursor + 1, packet);
      assertLinked(c, 1);
      assertLinked(c, id);
    }
    assert.equal(c.status().conflicts, 1);
    assert.equal(assertLinked(c, id), first === "assignment" ? custom : 1);
    assert.equal(assertLinked(c, 1), first === "assignment" ? custom : 1);
  });
}
