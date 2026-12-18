import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import type { CoreCollection } from "../../../packages/anki-core/src/index.ts";
import { fixture, grade } from "./fixture.ts";

function edit(db: CoreCollection, index: number, value: string) {
  const [[nid]] = db.query("SELECT min(id) FROM notes");
  const note = db.invoke<{ fields: string[] }>("GetNote", { nid });
  note.fields[index] = value;
  db.invoke("UpdateNotes", { notes: [note] });
}

const signal = () => AbortSignal.timeout(5000);

test("the server persists one winner for an offline turn and arbitrates the competing resolutions", async (t) => {
  const { mac, phone, relay, connect, config, startRelay } = fixture(t);
  const first = await startRelay();
  config.url = first.url;
  const a = connect(mac);
  const b = connect(phone);
  grade(a.db, "easy");
  grade(b.db, "good");
  const winner = await a.exchange(signal());
  assert.equal(winner.changes[0].verdict, "accepted");
  const lost = await b.exchange(signal());
  assert.deepEqual(
    lost.changes.map((c) => c.verdict),
    ["accepted", "conflict"],
  );
  await first.close();
  await startRelay(Number(new URL(config.url).port));
  assert.deepEqual(await b.exchange(signal()), lost);
  const [one, two] = lost.changes;

  // Missing or inconsistent decisions can't advance the local cursor
  // or retire queued work, even when the ciphertext itself is valid.
  assert.throws(() => a.apply(1, { id: one.id, body: one.body }));
  assert.throws(() => a.apply(1, { ...one, verdict: "rebased" }));
  assert.deepEqual(a.status(), { cursor: 0, pending: 1, conflicts: 0 });
  for (const peer of [a, b]) {
    peer.apply(1, one);
    assert.throws(() => peer.apply(2, { ...two, verdict: "accepted" }));
    peer.apply(2, two);
    assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[4]]);
    const [entry] = peer.inspect(null).entries;
    peer.resolve({ ...entry, choice: peer === a ? "keep" : "restore" });
  }
  const restore = await b.exchange(signal());
  assert.equal(restore.changes[0].verdict, "accepted");
  const final = await a.exchange(signal());
  assert.deepEqual(
    final.changes.map((c) => c.verdict),
    ["accepted", "conflict"],
  );
  for (const peer of [a, b]) {
    await peer.step(false, signal());
    assert.deepEqual(peer.status(), { cursor: 4, pending: 0, conflicts: 0 });
    assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[3]]);
  }
  using server = new DatabaseSync(join(relay, "stream.sqlite"), { readOnly: true });
  const rows = server.prepare("SELECT resource,op FROM versions").all();
  assert(rows.length >= 2);
  for (const row of rows) {
    assert.match(String(row.resource), /^[0-9a-f]{32}$/);
    assert.equal(row.op, restore.changes[0].id);
  }
});

test("field versions accept independent edits and reject a chain descending from a stale edit", async (t) => {
  const { mac, phone, connect, config, startRelay } = fixture(t);
  config.url = (await startRelay()).url;
  const a = connect(mac);
  const b = connect(phone);
  edit(a.db, 0, "Mac question");
  edit(b.db, 1, "Phone answer");
  edit(b.db, 0, "Phone question");
  edit(b.db, 0, "Later offline question");
  await a.step(false, signal());
  const page = await b.exchange(signal());
  assert.deepEqual(
    page.changes.map((c) => c.verdict),
    ["accepted", "accepted", "conflict", "conflict"],
  );
  for (const entry of page.changes) {
    assert(!Buffer.from(entry.body, "hex").includes("question"));
  }
  await b.step(false, signal());
  await a.step(false, signal());
  for (const peer of [a, b]) {
    assert.equal(peer.status().conflicts, 2);
    assert.deepEqual(peer.db.query("SELECT flds FROM notes ORDER BY id LIMIT 1"), [
      ["Mac question\x1fPhone answer"],
    ]);
  }
  edit(b.db, 0, "After catch-up");
  assert.equal((await b.exchange(signal())).changes[0].verdict, "accepted");
  await a.step(false, signal());
  assert.deepEqual(a.db.query("SELECT flds FROM notes ORDER BY id LIMIT 1"), [
    ["After catch-up\x1fPhone answer"],
  ]);
});

test("a client cannot choose its own verdict, skip a fragment or partially commit a bad batch", async (t) => {
  const { mac, connect, config, startRelay } = fixture(t);
  config.url = (await startRelay()).url;
  const a = connect(mac);
  const send = async (packets: unknown[], protocol = 6) =>
    fetch(config.url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + config.token },
      body: JSON.stringify({ protocol, cursor: 0, packets }),
      signal: signal(),
    });
  grade(a.db, "good");
  const [gradePacket] = a.pending().packets;
  assert.equal((await send([gradePacket], 1)).status, 426);
  assert(!(await send([{ ...gradePacket, verdict: "accepted" }])).ok);
  const malformed = { id: "1".repeat(24), body: "a".repeat(32) };
  assert.equal((await send([gradePacket, malformed])).status, 400);
  assert.equal((await (await send([])).json()).head, 0);
  assert.equal((await a.exchange(signal())).changes[0].verdict, "accepted");
  await a.step(false, signal());
  edit(a.db, 1, "X".repeat(400000));
  const [part] = a.pending().packets;
  await a.step(false, signal());
  const [second] = a.pending().packets;
  // Drop the second range locally in this test only. The server must
  // still expect it after seeing an out-of-sequence third range.
  a.apply(3, { ...second, verdict: "staged" });
  const [third] = a.pending().packets;
  assert.equal((await send([third])).status, 409);
  assert.equal((await (await send([part])).json()).head, 2);
  assert.equal((await (await send([second, third])).json()).head, 4);
});

test("server order chooses the latest flag without overwriting the card's accepted schedule", async (t) => {
  const { mac, phone, connect, config, startRelay } = fixture(t);
  config.url = (await startRelay()).url;
  const a = connect(mac);
  const b = connect(phone);
  const [[cid]] = a.db.query("SELECT min(id) FROM cards");
  // Make the first local write arrive last. Device clocks play no role.
  b.db.invoke("SetFlag", { cardIds: [cid], flag: 3 });
  a.db.invoke("SetFlag", { cardIds: [cid], flag: 1 });
  grade(a.db, "easy");
  await a.step(false, signal());
  assert.deepEqual(
    (await b.exchange(signal())).changes.map((c) => c.verdict),
    ["accepted", "accepted", "rebased"],
  );
  for (const peer of [b, a]) {
    await peer.step(false, signal());
    assert.deepEqual(peer.db.query("SELECT flags,reps FROM cards WHERE id=?", [cid]), [[3, 1]]);
    assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[4]]);
    assert.deepEqual(peer.status(), { cursor: 3, pending: 0, conflicts: 0 });
  }
});

test("a device honors a server rejection even when the local precondition matched", (t) => {
  const { mac, connect } = fixture(t);
  const a = connect(mac);
  grade(a.db, "easy");
  const [packet] = a.pending().packets;
  assert.deepEqual(a.db.query("SELECT ease FROM revlog"), [[4]]);
  a.apply(1, { ...packet, verdict: "conflict" });
  assert.deepEqual(a.db.query("SELECT ease FROM revlog"), []);
  assert.deepEqual(a.status(), { cursor: 1, pending: 0, conflicts: 1 });
  assert.equal(a.inspect(null).entries[0].retained?.rating, 4);
});
