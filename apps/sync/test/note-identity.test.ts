import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { deckFixture } from "./deck-fixture.ts";
import { openFixture, sealFixture } from "./packet-fixture.ts";

test("new notes authenticate opaque identity claims while historical writes replay unchanged", async (t) => {
  const { a, b, c, key, add, id } = await deckFixture(t);
  add(a);
  const [[value]] = a.db.query(
    "SELECT guid FROM notes JOIN cards ON notes.id=cards.nid WHERE did=?",
    [id],
  );
  const guid = Buffer.from(String(value));
  const packet = a.pending().packets[0];
  assert(!Buffer.from(packet.body, "hex").includes(guid));
  const derived = createHmac("sha256", Buffer.from(key, "hex"))
    .update("Orbit/versions/v1")
    .digest();
  const identity = createHmac("sha256", derived)
    .update("note-guid/" + guid.toString("hex"))
    .digest("hex")
    .slice(0, 32);
  const count = parseInt(packet.body.slice(32, 40), 16);
  const start = 48 + parseInt(packet.body.slice(40, 48), 16) * 58;
  const header = packet.body.slice(0, start + count * 56);
  const text = openFixture(key, packet, header);
  assert(text.startsWith("L["));
  const original = text.slice(text.indexOf("\n") + 1);
  assert(original.startsWith("G["));
  const offset = header.indexOf(identity, start);
  assert(offset >= start);
  assert.equal((offset - start) % 56, 0);

  // Pre-layout imports named the deck alone. Build that historical
  // header independently so replay never treats a layout as a deck.
  const deck = createHmac("sha256", Buffer.from(key, "hex"))
    .update("Orbit/deck-generation/v1/" + id)
    .digest("hex")
    .slice(0, 32);
  const guard = header.indexOf(deck, 48) - 2;
  assert(guard >= 48 && guard < start);
  const historical =
    Buffer.from("Orbit/writes/v3\x00").toString("hex") +
    (count - 1).toString(16).padStart(8, "0") +
    "00000001" +
    header.slice(guard, guard + 58) +
    header.slice(start, offset) +
    header.slice(offset + 56);
  const before = c.status();
  const cursor = before.cursor + 1;
  assert.throws(() => c.apply(cursor, sealFixture(key, historical, original)));
  assert.throws(() => c.apply(cursor, sealFixture(key, header, text.replace("\nG[", "\n["))));
  assert.deepEqual(c.status(), before);
  c.apply(cursor, sealFixture(key, historical, original.slice(1)));
  b.apply(cursor, { ...packet, verdict: "accepted" });
  const query = "SELECT * FROM notes ORDER BY id";
  assert.deepEqual(c.db.query(query), a.db.query(query));
  assert.deepEqual(c.db.query(query), b.db.query(query));
  assert.deepEqual(c.db.query("SELECT op FROM orbit_versions WHERE resource=?", [identity]), []);
  assert.deepEqual(b.db.query("SELECT op FROM orbit_versions WHERE resource=?", [identity]), [
    [packet.id],
  ]);
});
