import assert from "node:assert/strict";
import { openBytes, sealFixture } from "./packet-fixture.ts";
import test, { type TestContext } from "node:test";
import { answer } from "./fixture.ts";
import { checkReplicas, signal } from "./deck-fixture.ts";
import { devices } from "./three-devices.ts";

type Peer = Awaited<ReturnType<typeof devices>>["a"];

// Rebuild the previous JSON format from a writer with just one pending
// grade or undo. This checks the binary reader against an independent
// source of real scheduler rows, including add-on data and deck counters.
function replayPacket(key: string, writer: Peer, marker: string, parent?: string) {
  const { db } = writer;
  const [packet] = writer.pending().packets;
  const header = packet.body.slice(0, 40 + 56);
  assert.equal(header.slice(32, 40), "00000001");
  const read = {
    cards: "SELECT * FROM cards WHERE id=?",
    decks: "SELECT id,name,mtime_secs,usn,hex(common),hex(kind) FROM decks WHERE id=?",
    revlog: "SELECT * FROM revlog WHERE id=?",
  };
  const rows = db
    .query("SELECT kind,k,confirmed FROM orbit_shadow ORDER BY kind DESC, k DESC")
    .map(([kind, k, confirmed]) => {
      const id = JSON.parse(String(k));
      const after = db.query(read[kind as keyof typeof read], id)[0] ?? null;
      return { table: kind, key: id, before: JSON.parse(String(confirmed)), after };
    });
  if (parent) rows.reverse();
  return sealFixture(
    key,
    parent ? header.slice(0, -24) + parent : header,
    marker + JSON.stringify(rows),
  );
}

test("unmarked historical grades replay unchanged and unknown formats stop before commit", async (t) => {
  const { a, b, c, at, ids, key } = await devices(t);
  answer(a.db, ids[0], "GOOD", at, 1200);
  answer(b.db, ids[1], "EASY", at, 1300);
  c.apply(1, replayPacket(key, a, ""));
  const before = c.status();
  const unknown = replayPacket(key, b, "Z");
  assert.throws(() => c.apply(2, unknown));
  await assert.rejects(c.applyCooperatively(2, unknown), /Unable to verify/);
  assert.deepEqual(c.status(), before);
  // Old replicas retained the collision as a conflict. A new device
  // joining that log must reach the same history, even after upgrade.
  c.apply(2, replayPacket(key, b, ""));
  assert.deepEqual(c.status(), { cursor: 2, pending: 0, conflicts: 1 });
  assert.deepEqual(c.db.query("SELECT id,cid,time FROM revlog"), [[at, ids[0], 1200]]);
});

test("packed grades and undos reproduce earlier review rows for a nested deck", async (t) => {
  const { a, b, c, key, at } = await devices(t, 3);
  const [[cid]] = a.db.query(
    "SELECT c.id FROM cards c JOIN notes n ON c.nid=n.id WHERE n.flds LIKE 'Planet %' LIMIT 1",
  );
  answer(a.db, cid, "GOOD", at, 1950);
  let parent: string | undefined;
  for (const cursor of [1, 2]) {
    const [packed] = a.pending().packets;
    const old = replayPacket(key, a, "R", parent);
    const bytes = openBytes(key, packed, packed.body.slice(0, 96));
    assert.equal(bytes.subarray(0, 2).toString(), "RP");
    t.diagnostic(
      `Review operation ${cursor} used ${packed.body.length} bytes, previously ${old.body.length}`,
    );
    assert(packed.body.length < old.body.length / 2);
    b.apply(cursor, { ...packed, verdict: "accepted" });
    a.apply(cursor, { ...packed, verdict: "accepted" });
    c.apply(cursor, old);
    parent = old.id;
    for (const peer of [a, b, c]) {
      assert.deepEqual(peer.status(), { cursor, pending: 0, conflicts: 0 });
      for (const table of ["revlog", "cards", "decks"]) {
        const sql = "SELECT * FROM " + table + " ORDER BY id";
        assert.deepEqual(peer.db.query(sql), a.db.query(sql), table);
      }
    }
    if (cursor === 1) a.db.invoke("Undo");
  }
});

test("malformed packed reviews cannot advance the cursor or retire a pending answer", async (t) => {
  const {
    a,
    b,
    ids: [cid],
    key,
    at,
  } = await devices(t);
  answer(a.db, cid, "AGAIN", at, 1000);
  answer(b.db, cid, "EASY", at + 1000, 900);
  const [packet] = a.pending().packets;
  const header = packet.body.slice(0, 96);
  const payload = openBytes(key, packet, header);
  assert.equal(payload.subarray(0, 2).toString(), "RP");
  const before = b.pending();
  for (const invalid of [
    payload.subarray(1),
    payload.subarray(0, -1),
    Buffer.from("RP"),
    Buffer.concat([Buffer.from("RD"), payload.subarray(1)]),
    Buffer.concat([payload, Buffer.from([64, 1])]), // unknown field
    Buffer.concat([payload, Buffer.from([8, 0])]), // explicit default
    Buffer.concat([payload, Buffer.alloc(4097)]),
  ]) {
    assert.throws(() => b.apply(1, sealFixture(key, header, invalid)));
    assert.deepEqual(b.pending(), before);
    assert.deepEqual(b.db.query("SELECT cid,ease FROM revlog"), [[cid, 4]]);
  }
  // A paired client can seal a valid payload under the wrong resource.
  // The receiver independently recomputes the write set after unpacking.
  const other = header.slice(0, 40) + (header[40] === "0" ? "1" : "0") + header.slice(41);
  assert.throws(() => b.apply(1, sealFixture(key, other, payload)));
  assert.deepEqual(b.pending(), before);
  b.apply(1, { ...packet, verdict: "accepted" });
  assert.equal(b.status().cursor, 1);
  assert.equal(b.status().pending, 1);
});

// Simulate quitting an earlier build with a durable unsent grade.
// Recreate its JSON packet with a fresh nonce and preserve the matching
// predecessor index, exactly as the older journal would have written it.
async function upgrade(t: TestContext) {
  const {
    a,
    b,
    c,
    ids: [cid],
    at,
    key,
    reopen,
  } = await devices(t);
  answer(b.db, cid, "AGAIN", at, 800);
  const original = b.pending().packets[0];
  const { id, body } = replayPacket(key, b, "R");
  b.db.query("UPDATE orbit_outbox SET id=?, body=? WHERE id=?", [id, body, original.id]);
  b.db.query("UPDATE orbit_proposals SET op=? WHERE op=?", [id, original.id]);
  b.db.close();
  const phone = reopen();
  assert.deepEqual(phone.pending().packets, [{ id, body }]);
  answer(phone.db, cid, "GOOD", at + 1500, 1100);
  const [old, packed] = phone.pending().packets;
  assert.deepEqual(old, { id, body });
  assert.equal(packed.body.slice(72, 96), old.id);
  assert.equal(openBytes(key, packed, packed.body.slice(0, 96)).subarray(0, 2).toString(), "RP");
  return { a, b: phone, c, cid, at, reopen };
}

test("an unsent earlier grade and its packed successor retry in order after a lost response", async (t) => {
  const { a, b, c, reopen } = await upgrade(t);
  const pending = b.pending();
  const { changes } = await b.exchange(signal());
  assert.deepEqual(
    changes.map((p) => p.verdict),
    ["accepted", "accepted"],
  );
  b.db.close();
  const phone = reopen();
  assert.deepEqual(phone.pending(), pending);
  await checkReplicas([phone, a, c], 0);
  assert.equal(c.status().cursor, 2);
  assert.deepEqual(c.db.query("SELECT ease,time FROM revlog ORDER BY id"), [
    [1, 800],
    [3, 1100],
  ]);
});

test("an older offline answer and its packed successor restore as a single branch", async (t) => {
  const { a, b, c, cid, at } = await upgrade(t);
  answer(a.db, cid, "EASY", at - 1000, 950);
  await checkReplicas([a, b, c], 1);
  const [entry] = c.inspect(null).entries;
  assert.equal(entry.current?.rating, 4);
  assert.deepEqual(
    entry.retainedReviews?.map((r) => r.rating),
    [1, 3],
  );
  assert(entry.canRestore);
  c.resolve({ ...entry, choice: "restore" });
  await checkReplicas([c, a, b], 0);
  assert.deepEqual(b.db.query("SELECT ease,time FROM revlog ORDER BY id"), [
    [1, 800],
    [3, 1100],
  ]);
});
