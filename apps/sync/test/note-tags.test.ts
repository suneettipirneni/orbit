import { createHmac } from "node:crypto";
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { sealFixture } from "./packet-fixture.ts";
import { fixture } from "./fixture.ts";
import type { CoreCollection } from "../../../packages/anki-core/src/index.ts";

const signal = () => AbortSignal.timeout(5000);
function edit(db: CoreCollection, nid: number, tags: string[], front?: string) {
  const note = db.invoke<{ fields: string[]; tags: string[] }>("GetNote", { nid });
  note.tags = tags;
  if (front) note.fields[0] = front;
  db.invoke("UpdateNotes", { notes: [note] });
}
function read(db: CoreCollection, nid: number) {
  return db.invoke<{ fields: string[]; tags: string[] }>("GetNote", { nid });
}
async function pair(t: TestContext) {
  const { mac, phone, config, connect, startRelay } = fixture(t);
  config.url = (await startRelay()).url;
  const a = connect(mac);
  const b = connect(phone);
  const ids = a.db.query("SELECT id FROM notes ORDER BY id").map(([id]) => Number(id));
  return { a, b, ids, config, connect, mac, phone };
}
function snapshot(db: CoreCollection) {
  return {
    notes: db.query("SELECT id,tags,flds,sfld,csum FROM notes ORDER BY id"),
    catalog: db.query("SELECT tag FROM tags ORDER BY tag"),
  };
}

test("independent offline tag edits merge with an edited field on the same note", async (t) => {
  const {
    a,
    b,
    ids: [nid],
  } = await pair(t);
  edit(a.db, nid, ["science::stars", "keep"]);
  for (const peer of [a, b]) await peer.step(false, signal());
  edit(a.db, nid, ["keep", "physics"], "A star close to Earth?");
  edit(b.db, nid, ["science::stars", "biology"]);
  await a.step(false, signal());
  const page = await b.exchange(signal());
  assert.deepEqual(
    page.changes.map((p) => p.verdict),
    ["accepted", "accepted"],
  );
  for (const peer of [b, a]) {
    await peer.step(false, signal());
    assert.equal(peer.status().conflicts, 0);
    const note = read(peer.db, nid);
    assert.deepEqual(note.tags, ["biology", "physics"]);
    assert.equal(note.fields[0], "A star close to Earth?");
  }
  assert.deepEqual(snapshot(a.db), snapshot(b.db));
});

test("overlapping bulk additions coalesce and survive a dropped acknowledgement and restart", async (t) => {
  const { a, b, ids, phone, connect } = await pair(t);
  a.db.invoke("AddNoteTags", { noteIds: ids.slice(0, 2), tags: "physics stars" });
  b.db.invoke("AddNoteTags", { noteIds: ids.slice(1), tags: "physics unit::one" });
  await a.step(false, signal());
  const page = await b.exchange(signal());
  assert.deepEqual(
    page.changes.map((p) => p.verdict),
    ["accepted", "rebased"],
  );
  b.db.close();
  const resumed = connect(phone);
  assert.deepEqual(await resumed.exchange(signal()), page);
  for (const peer of [resumed, a]) {
    await peer.step(false, signal());
    assert.equal(peer.status().conflicts, 0);
    assert.deepEqual(
      ids.map((nid) => read(peer.db, nid).tags),
      [
        ["physics", "stars"],
        ["physics", "stars", "unit::one"],
        ["physics", "unit::one"],
      ],
    );
  }
  assert.deepEqual(snapshot(a.db), snapshot(resumed.db));
});

test("a stale removal cannot erase an unseen offline addition of the same tag", async (t) => {
  const {
    a,
    b,
    ids: [nid],
  } = await pair(t);
  edit(a.db, nid, ["important"]);
  edit(b.db, nid, ["important"]);
  await a.step(false, signal());
  edit(a.db, nid, []);
  await b.step(false, signal());
  const page = await a.exchange(signal());
  assert.deepEqual(
    page.changes.map((p) => p.verdict),
    ["rebased", "conflict"],
  );
  for (const peer of [a, b]) {
    await peer.step(false, signal());
    assert.equal(peer.status().conflicts, 1);
    assert.deepEqual(read(peer.db, nid).tags, ["important"]);
  }
  edit(b.db, nid, []);
  for (const peer of [b, a]) {
    await peer.step(false, signal());
    assert.deepEqual(read(peer.db, nid).tags, []);
  }
});

test("case-equivalent Unicode names share one opaque claim and the first registration", async (t) => {
  const {
    a,
    b,
    config,
    ids: [nid],
  } = await pair(t);
  edit(a.db, nid, ["Straße"]);
  edit(b.db, nid, ["STRASSE"]);
  const key = createHmac("sha256", Buffer.from(config.key, "hex"))
    .update("Orbit/versions/v1")
    .digest();
  const name = Buffer.from("strasse").toString("hex");
  const token = createHmac("sha256", key)
    .update(`note-tag/${name}/0/[${nid}]`)
    .digest("hex")
    .slice(0, 32);
  for (const peer of [a, b]) {
    const [packet] = peer.pending().packets;
    assert.equal(packet.body.slice(40, 72), token);
  }
  await a.step(false, signal());
  const page = await b.exchange(signal());
  assert.deepEqual(
    page.changes.map((p) => p.verdict),
    ["accepted", "rebased"],
  );
  for (const peer of [b, a]) {
    await peer.step(false, signal());
    assert.equal(peer.status().conflicts, 0);
    assert.deepEqual(read(peer.db, nid).tags, ["Straße"]);
  }
  assert.deepEqual(snapshot(a.db), snapshot(b.db));
});

test("a competing field rejects the entire edit including an otherwise independent tag", async (t) => {
  const {
    a,
    b,
    ids: [nid],
  } = await pair(t);
  edit(a.db, nid, ["first"], "First question");
  edit(b.db, nid, ["second"], "Second question");
  await a.step(false, signal());
  const page = await b.exchange(signal());
  assert.deepEqual(
    page.changes.map((p) => p.verdict),
    ["accepted", "conflict"],
  );
  for (const peer of [b, a]) {
    await peer.step(false, signal());
    assert.equal(peer.status().conflicts, 1);
    const note = read(peer.db, nid);
    assert.deepEqual(note.tags, ["first"]);
    assert.equal(note.fields[0], "First question");
  }
  assert.deepEqual(snapshot(a.db), snapshot(b.db));
  // The rejected write must not advance the tag's version.
  edit(b.db, nid, ["first", "second"]);
  assert.equal((await b.exchange(signal())).changes[0].verdict, "accepted");
  for (const peer of [b, a]) {
    await peer.step(false, signal());
    assert.deepEqual(read(peer.db, nid).tags, ["first", "second"]);
  }
});

// Build an old packet independently of the current writer. A fresh device
// must still be able to replay a log whose first changes predate tag deltas.
test("whole-column tag history replays and new claims are checked against the payload", async (t) => {
  const {
    a,
    config,
    ids: [nid],
  } = await pair(t);
  const [before] = a.db.query("SELECT * FROM notes WHERE id=?", [nid]);
  const after = before.slice();
  after[5] = " historical ";
  const secret = Buffer.from(config.key, "hex");
  const key = createHmac("sha256", secret).update("Orbit/versions/v1").digest();
  const claim = (input: string) =>
    createHmac("sha256", key).update(input).digest("hex").slice(0, 32);
  function packet(marker: string, resource: string) {
    const header =
      Buffer.from("Orbit/writes/" + marker).toString("hex") +
      "00000001" +
      claim(resource) +
      "0".repeat(24);
    const rows = JSON.stringify([{ table: "notes", key: [nid], before, after }]);
    return sealFixture(config.key, header, rows);
  }
  // A valid AEAD with a mismatched membership token still fails verification.
  assert.throws(() => a.apply(1, packet("v2\x01", `tags/0/[${nid}]`)));
  assert.equal(a.status().cursor, 0);
  a.apply(1, packet("v1\x00", `tags/0/[${nid}]`));
  assert.deepEqual(read(a.db, nid).tags, ["historical"]);
  edit(a.db, nid, ["historical", "current"]);
  const [next] = a.pending().packets;
  a.apply(2, { ...next, verdict: "accepted" });
  assert.deepEqual(read(a.db, nid).tags, ["current", "historical"]);
  assert.deepEqual(a.status(), { cursor: 2, pending: 0, conflicts: 0 });
});

test("long offline tag histories survive partial catch-up and a restart on both devices", async (t) => {
  const {
    a,
    b,
    ids: [nid],
    connect,
    mac,
    phone,
  } = await pair(t);
  const count = 321;
  const expected: string[] = [];
  // Repeated additions and removals depend on unacknowledged local
  // predecessors. Neither client has seen any of the other's changes.
  for (const [side, peer] of [a, b].entries()) {
    const local = new Set<string>();
    for (let i = 0; i < count; i++) {
      const tag = `unit${side}::topic${i % 13}`;
      if (!local.delete(tag)) local.add(tag);
      edit(peer.db, nid, [...local]);
    }
    expected.push(...local);
    assert.equal(peer.status().pending, count);
  }
  await a.step(false, signal());
  await b.exchange(signal()); // Lose the response after server commit.
  for (const peer of [a, b]) {
    assert(peer.status().pending > 0);
    peer.db.close();
  }
  const resumed = [connect(mac), connect(phone)];
  for (let round = 0; round < 20; round++) {
    for (const peer of resumed) await peer.step(false, signal());
    if (resumed.every((peer) => peer.status().cursor === 2 * count)) break;
  }
  for (const peer of resumed) {
    assert.deepEqual(peer.status(), { pending: 0, cursor: 2 * count, conflicts: 0 });
    assert.deepEqual(read(peer.db, nid).tags, expected.slice().sort());
  }
  assert.deepEqual(snapshot(resumed[0].db), snapshot(resumed[1].db));
});

test("offline case-only tag renames keep the final spelling through partial replay", async (t) => {
  const {
    a,
    b,
    ids: [nid],
    connect,
    mac,
  } = await pair(t);
  edit(a.db, nid, ["Physics"]);
  for (const [currentPrefix, newPrefix] of [
    ["Physics", "physics"],
    ["physics", "PHYSICS"],
  ]) {
    a.db.invoke("RenameTags", { currentPrefix, newPrefix });
  }
  const expected = snapshot(a.db);
  assert.deepEqual(read(a.db, nid).tags, ["PHYSICS"]);
  assert.equal(a.status().pending, 3);
  const page = await a.exchange(signal());
  a.db.close();
  const resumed = connect(mac);
  for (const [i, packet] of page.changes.entries()) {
    resumed.apply(i + 1, packet);
    assert.deepEqual(snapshot(resumed.db), expected);
  }
  await b.step(false, signal());
  for (const peer of [resumed, b]) {
    assert.deepEqual(peer.status(), { cursor: 3, pending: 0, conflicts: 0 });
    assert.deepEqual(peer.db.query("SELECT * FROM orbit_shadow"), []);
    assert.deepEqual(snapshot(peer.db), expected);
  }
});

test("a failed Unicode tag rename rolls back the whole subtree and retries with undo", async (t) => {
  const {
    a,
    b,
    ids: [nid],
  } = await pair(t);
  edit(a.db, nid, ["Straße::eins", "Straße::zwei"]);
  for (const peer of [a, b]) await peer.step(false, signal());
  const before = snapshot(a.db);
  const rename = () => a.db.invoke("RenameTags", { currentPrefix: "Straße", newPrefix: "STRASSE" });
  a.db.query(
    "CREATE TEMP TRIGGER fail_tag BEFORE INSERT ON orbit_outbox BEGIN SELECT RAISE(ABORT,'disk full'); END",
  );
  assert.throws(rename, /disk full/);
  a.db.query("DROP TRIGGER fail_tag");
  assert.deepEqual(snapshot(a.db), before);
  assert.equal(a.status().pending, 0);
  assert.deepEqual(a.db.query("SELECT * FROM orbit_shadow"), []);
  rename();
  const after = snapshot(a.db);
  assert.deepEqual(read(a.db, nid).tags, ["STRASSE::eins", "STRASSE::zwei"]);
  for (const [command, expected] of [
    [null, after],
    ["Undo", before],
    ["Redo", after],
  ] as const) {
    if (command) a.db.invoke(command);
    for (const peer of [a, b]) {
      await peer.step(false, signal());
      assert.equal(peer.status().conflicts, 0);
      assert.deepEqual(snapshot(peer.db), expected);
    }
  }
});

test("a spelling change cannot replace an unrelated catalog key", async (t) => {
  const { a, config } = await pair(t);
  // Use the same authenticated envelope for both attempts so rejection
  // cannot be explained by an unsupported header or a bad signature.
  const header = Buffer.from("Orbit/writes/v1\x00").toString("hex") + "00000000";
  function registration(name: string) {
    const rows = [{ table: "tags", key: ["Physics"], before: null, after: [name, -1, 0, null] }];
    return sealFixture(config.key, header, JSON.stringify(rows));
  }
  const before = snapshot(a.db);
  assert.throws(() => a.apply(1, registration("Chemistry")));
  assert.equal(a.status().cursor, 0);
  assert.deepEqual(snapshot(a.db), before);
  a.apply(1, registration("Physics"));
  assert.deepEqual(a.db.query("SELECT tag FROM tags WHERE tag='Physics'"), [["Physics"]]);
});
