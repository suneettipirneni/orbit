import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { checkReplicas } from "./deck-fixture.ts";
import { answer } from "./fixture.ts";
import { openFixture, sealFixture } from "./packet-fixture.ts";
import { devices } from "./three-devices.ts";

const description = "Offline astronomy notes. ".repeat(4000);
type Peer = Awaited<ReturnType<typeof devices>>["a"];

function describe(peer: Peer, text: string) {
  const deck = peer.db.invoke<{ normal: { description: string } }>("GetDeck", { did: 1 });
  deck.normal.description = text;
  peer.db.invoke("UpdateDeck", deck);
}

async function withDescription(t: TestContext) {
  const group = await devices(t);
  describe(group.a, description);
  await checkReplicas([group.a, group.b, group.c], 0);
  return group;
}

function checkSize(peer: Peer) {
  const [[bytes]] = peer.db.query("SELECT max(octet_length(body)) FROM orbit_outbox");
  assert(Number(bytes) > 0 && Number(bytes) < 4096, `Review packet used ${bytes} bytes`);
  return bytes;
}

test("a grade and undo stay small when the deck has a long description", async (t) => {
  const {
    a,
    b,
    c,
    ids: [cid],
    at,
  } = await withDescription(t);
  answer(b.db, cid, "GOOD", at, 1250);
  t.diagnostic(`Grade used ${checkSize(b)} bytes`);
  b.db.invoke("Undo");
  assert.equal(b.status().pending, 2);
  checkSize(b);
  await checkReplicas([b, a, c], 0);
  assert.deepEqual(c.db.query("SELECT id FROM revlog"), []);
});

test("a disconnected grade merges with a newer description and a peer's progress", async (t) => {
  const {
    a,
    b,
    c,
    ids: [card, other],
    at,
    reopen,
  } = await withDescription(t);
  answer(b.db, card, "EASY", at, 1400);
  checkSize(b);
  const packet = b.pending();
  b.db.close();
  describe(a, "Newer description");
  answer(a.db, other, "GOOD", at, 1250);
  await checkReplicas([a, c], 0);
  const phone = reopen();
  assert.deepEqual(phone.pending(), packet);
  await checkReplicas([phone, a, c], 0);
  const deck = phone.db.invoke<{
    normal: { description: string };
    common: { millisecondsStudied: number };
  }>("GetDeck", { did: 1 });
  assert.equal(deck.normal.description, "Newer description");
  assert.equal(deck.common.millisecondsStudied, 2650);
  assert.deepEqual(c.db.query("SELECT cid FROM revlog ORDER BY id"), [[other], [card]]);
});

async function compete(t: TestContext) {
  const group = await withDescription(t);
  const {
    a,
    b,
    c,
    ids: [cid],
    at,
  } = group;
  answer(a.db, cid, "EASY", at, 1400);
  answer(b.db, cid, "AGAIN", at + 1, 1100);
  await checkReplicas([a, b, c], 1);
  const [entry] = b.inspect(null).entries;
  assert(entry.canRestore);
  b.resolve({ ...entry, choice: "restore" });
  checkSize(b);
  return group;
}

test("restoring a competing answer preserves the original deck description", async (t) => {
  const { a, b, c } = await compete(t);
  await checkReplicas([b, a, c], 0);
  assert.deepEqual(a.db.query("SELECT ease,time FROM revlog"), [[1, 1100]]);
  assert.equal(
    a.db.invoke<{ normal: { description: string } }>("GetDeck", { did: 1 }).normal.description,
    description,
  );
});

test("a changed deck blocks an offline restore and a second attempt", async (t) => {
  const { a, b, c } = await compete(t);
  describe(a, "Newer description");
  await checkReplicas([a, b, c], 1);
  assert.deepEqual(b.db.query("SELECT ease,time FROM revlog"), [[4, 1400]]);
  const [entry] = b.inspect(null).entries;
  assert.equal(entry.canRestore, false);
  assert.throws(() => b.resolve({ ...entry, choice: "restore" }));
});

test("invalid deck references cannot advance replay and earlier full grades still apply", async (t) => {
  const {
    a,
    b,
    c,
    ids: [cid],
    at,
    key,
  } = await withDescription(t);
  answer(b.db, cid, "GOOD", at, 1250);
  const [packet] = b.pending().packets;
  const header = packet.body.slice(0, 40 + 56);
  assert.equal(header.slice(32, 40), "00000001");
  const text = openFixture(key, packet, header);
  assert(text.startsWith("RD["));
  const changes = JSON.parse(text.slice(2)) as {
    table: string;
    before: unknown[];
    after: unknown[];
  }[];
  const deck = changes.find((change) => change.table === "decks")!;
  assert.deepEqual(deck.before[5], deck.after[5]);
  const before = c.status();
  const cursor = before.cursor + 1;
  const reject = (payload: string) => {
    assert.throws(() => c.apply(cursor, sealFixture(key, header, payload)));
    assert.deepEqual(c.status(), before);
    assert.deepEqual(c.db.query("SELECT id FROM revlog"), []);
  };
  reject("R" + text.slice(2));
  reject(text.slice(1));
  deck.after[5] = { kindHash: "a".repeat(64) };
  reject("RD" + JSON.stringify(changes));
  deck.before[5] = deck.after[5] = { kindHash: "bad" };
  reject("RD" + JSON.stringify(changes));
  const [[original]] = a.db.query("SELECT hex(kind) FROM decks WHERE id=1");
  deck.before[5] = deck.after[5] = original;
  reject("RD" + JSON.stringify(changes));
  c.apply(cursor, sealFixture(key, header, "R" + JSON.stringify(changes)));
  a.apply(cursor, { ...packet, verdict: "accepted" });
  for (const table of ["revlog", "cards", "decks"]) {
    const sql = "SELECT * FROM " + table + " ORDER BY id";
    assert.deepEqual(c.db.query(sql), a.db.query(sql), table);
  }
});
