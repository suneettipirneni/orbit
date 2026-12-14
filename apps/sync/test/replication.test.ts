import assert from "node:assert/strict";
import test from "node:test";
import { fixture } from "./fixture.ts";
import type { CoreCollection } from "../../../packages/anki-core/src/index.ts";
import { replica } from "../../../packages/collection/src/native/orbit-sync.ts";

function grade(db: CoreCollection, rating: "good" | "easy") {
  const { cards } = db.invoke<{
    cards: { card: { id: string }; states: { current: object; good: object; easy: object } }[];
  }>("GetQueuedCards", { fetchLimit: 1 });
  const { card, states } = cards[0];
  db.invoke("AnswerCard", {
    cardId: card.id,
    currentState: states.current,
    newState: states[rating],
    rating: rating.toUpperCase(),
    answeredAtMillis: String(Date.now()),
    millisecondsTaken: 1200,
  });
}

function edit(db: CoreCollection, index: number, value: string) {
  const nid = db.query("SELECT min(id) FROM notes")[0][0];
  const note = db.invoke<{ fields: string[] }>("GetNote", { nid });
  note.fields[index] = value;
  db.invoke("UpdateNotes", { notes: [note] });
}

function projection(db: CoreCollection) {
  return ["cards", "notes", "decks", "revlog"].map((table) =>
    db.query("SELECT * FROM " + table + " ORDER BY id"),
  );
}

test("a forced journal failure rolls back the entire native grade", (t) => {
  const { mac, connect } = fixture(t);
  const a = connect(mac);
  const before = projection(a.db);
  a.db.query(
    "CREATE TEMP TRIGGER fail_sync BEFORE INSERT ON orbit_outbox BEGIN SELECT RAISE(ABORT,'full disk'); END",
  );
  assert.throws(() => grade(a.db, "good"));
  assert.deepEqual(projection(a.db), before);
  assert.equal(a.status().pending, 0);
  a.db.close();
  const reopened = connect(mac);
  grade(reopened.db, "good");
  assert.equal(reopened.status().pending, 1);
});

test("durable encrypted grade, replay, bad ciphertext, undo and redo", (t) => {
  const { mac, phone, connect } = fixture(t);
  const initial = connect(mac);
  grade(initial.db, "easy");
  const [gradePacket] = initial.pending().packets;
  initial.db.close();
  const a = connect(mac),
    b = connect(phone);
  assert.deepEqual(a.pending().packets, [gradePacket]);
  assert.throws(() => b.apply(2, gradePacket));
  assert.throws(() => b.apply(1, { ...gradePacket, body: gradePacket.body.slice(2) }));
  assert.equal(b.status().cursor, 0);
  assert.deepEqual(a.apply(1, gradePacket).changed, []);
  assert.ok(b.apply(1, gradePacket).changed.length);
  assert.deepEqual(b.apply(1, gradePacket).changed, []);
  assert.deepEqual(projection(b.db), projection(a.db));
  // Anki undo belongs to the open session. Grade the next card after restart.
  grade(a.db, "easy");
  for (const method of ["", "Undo", "Redo"]) {
    if (method) a.db.invoke(method);
    const [packet] = a.pending().packets;
    const cursor = a.status().cursor + 1;
    a.apply(cursor, packet);
    b.apply(cursor, packet);
    assert.deepEqual(projection(a.db), projection(b.db));
  }
  assert.equal(b.status().pending, 0);
});

test("disjoint edits merge and a competing review is retained without double grading", (t) => {
  const { mac, phone, connect } = fixture(t);
  const a = connect(mac),
    b = connect(phone);
  edit(a.db, 0, "star");
  edit(b.db, 1, "Sun");
  grade(a.db, "easy");
  grade(b.db, "good");
  const packets = [...a.pending().packets, ...b.pending().packets];
  for (const peer of [a, b]) {
    packets.forEach((packet, i) => peer.apply(i + 1, packet));
    assert.deepEqual(peer.status(), { pending: 0, cursor: 4, conflicts: 1 });
    assert.deepEqual(peer.db.query("SELECT flds FROM notes ORDER BY id LIMIT 1"), [
      ["star\x1fSun"],
    ]);
    assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[4]]);
    const conflicts = peer.db.invoke<{ entries: { id: string }[] }>("OrbitSync", {
      action: "conflicts",
    });
    assert.equal(conflicts.entries[0].id, packets[3].id);
  }
  assert.deepEqual(projection(a.db), projection(b.db));
});

test("relay rejects other credentials, deduplicates after a lost response and survives restart", async (t) => {
  const { mac, phone, config, startRelay, connect } = fixture(t);
  async function start() {
    const server = await startRelay();
    config.url = server.url;
    return server;
  }
  const server = await start();
  assert.equal((await fetch(config.url, { method: "POST" })).status, 401);
  const a = connect(mac);
  grade(a.db, "good");
  const signal = AbortSignal.timeout(10000);
  const original = await a.exchange(signal);
  assert.equal(original.head, 1);
  await server.close();
  await start();
  const retry = replica(a.db, config);
  const page = await retry.exchange(signal);
  assert.deepEqual(page, original);
  const b = connect(phone);
  for (const { cursor, ...packet } of (await b.exchange(signal)).changes) {
    retry.apply(cursor, packet);
    b.apply(cursor, packet);
  }
  assert.deepEqual(projection(a.db), projection(b.db));
  assert.equal(a.status().pending, 0);
});
