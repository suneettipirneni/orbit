import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { checkReplicas, deckFixture, signal, step } from "./deck-fixture.ts";
import { answer } from "./fixture.ts";
import { devices } from "./three-devices.ts";

// Anki embeds add-on data in the same protobuf as daily counters.
// Exercise fragmented grades even when unchanged descriptions are omitted.
function enlarge(a: Peer, did: number) {
  const deck = a.db.invoke<{ common: { other: string } }>("GetDeck", { did });
  deck.common.other = Buffer.from(
    JSON.stringify({
      studyAddon: "Offline astronomy notes. ".repeat(4000),
    }),
  ).toString("base64");
  a.db.invoke("UpdateDeck", deck);
}

async function largeDeck(t: TestContext) {
  const group = await devices(t);
  const { a, b, c } = group;
  enlarge(a, 1);
  await checkReplicas([a, b, c], 0);
  return group;
}

type Peer = Awaited<ReturnType<typeof devices>>["a"];
function progress(peer: Peer) {
  const { common } = peer.db.invoke<{
    common: { newStudied: number; millisecondsStudied: number };
  }>("GetDeck", { did: 1 });
  return [common.newStudied, common.millisecondsStudied];
}

test("a fragmented pending grade stops counting as soon as its note is deleted", async (t) => {
  const {
    a,
    b,
    c,
    ids: [cid, other],
    at,
    reopen,
  } = await largeDeck(t);
  const [[nid]] = a.db.query("SELECT nid FROM cards WHERE id=?", [cid]);
  answer(b.db, cid, "GOOD", at, 1250);
  answer(b.db, other, "EASY", at + 1000, 1700);
  assert.deepEqual(progress(b), [2, 2950]);
  const [[size]] = b.db.query("SELECT min(octet_length(body)) FROM orbit_outbox");
  assert(Number(size) > 240 * 1024);
  const [[count, bytes]] = b.db.query(
    "SELECT count(*),max(octet_length(contribution)) FROM orbit_large_reviews",
  );
  assert.equal(count, 2);
  assert(Number(bytes) < 512);
  // One part is already durable at the relay but still owns no schedule.
  const first = await step(b);
  assert.equal(first.pending, 2);
  a.db.invoke("RemoveNotes", { noteIds: [nid] });
  await step(a);
  const { changes } = await b.exchange(signal());
  assert.equal(changes[0].verdict, "accepted");
  const before = b.pending();
  b.apply(changes[0].cursor, changes[0]);
  assert.deepEqual(b.pending().packets, before.packets);
  assert.deepEqual(b.db.query("SELECT cid FROM revlog"), [[other]]);
  assert.deepEqual(progress(b), [1, 1700]);
  b.db.close();
  const restarted = reopen();
  assert.deepEqual(progress(restarted), [1, 1700]);
  assert.deepEqual(restarted.db.query("SELECT count(*) FROM orbit_large_reviews"), [[2]]);
  await checkReplicas([restarted, a, c], 1);
  for (const peer of [restarted, a, c]) {
    assert.deepEqual(peer.db.query("SELECT cid FROM revlog"), [[other]]);
    assert.deepEqual(progress(peer), [1, 1700]);
    assert.equal(peer.inspect(null).entries[0].retained?.rating, 3);
    assert.deepEqual(peer.db.query("SELECT * FROM orbit_large_reviews"), []);
  }
});

test("upgrading during a fragmented grade preserves the exact upload and offline progress", async (t) => {
  const {
    a,
    b,
    c,
    ids: [cid],
    at,
    reopen,
  } = await largeDeck(t);
  const [[nid]] = a.db.query("SELECT nid FROM cards WHERE id=?", [cid]);
  answer(b.db, cid, "AGAIN", at, 1400);
  await step(b);
  const pending = b.pending();
  const records = b.db.query("SELECT op,hex(contribution) FROM orbit_large_reviews");
  assert.equal(records.length, 1);
  b.db.query("DROP TABLE orbit_large_reviews");
  b.db.close();
  const upgraded = reopen();
  assert.deepEqual(upgraded.pending(), pending);
  assert.deepEqual(
    upgraded.db.query("SELECT op,hex(contribution) FROM orbit_large_reviews"),
    records,
  );
  a.db.invoke("RemoveNotes", { noteIds: [nid] });
  await step(a);
  await step(upgraded);
  assert.equal(upgraded.status().pending, 1);
  assert.deepEqual(progress(upgraded), [0, 0]);
  assert.deepEqual(upgraded.db.query("SELECT id FROM revlog"), []);
  await checkReplicas([upgraded, a, c], 1);
});

test("a failed large grade rolls back its local projection and the queued packet together", async (t) => {
  const {
    a,
    b,
    c,
    ids: [cid],
    at,
  } = await largeDeck(t);
  b.db.query(
    "CREATE TEMP TRIGGER interrupt_packet BEFORE INSERT ON orbit_outbox BEGIN SELECT RAISE(ABORT,'disk full'); END",
  );
  assert.throws(() => answer(b.db, cid, "EASY", at, 1250));
  b.db.query("DROP TRIGGER interrupt_packet");
  for (const table of [
    "orbit_large_reviews",
    "orbit_outbox",
    "orbit_shadow",
    "orbit_proposals",
    "revlog",
  ]) {
    assert.deepEqual(b.db.query("SELECT * FROM " + table), [], table);
  }
  assert.deepEqual(progress(b), [0, 0]);
  answer(b.db, cid, "EASY", at, 1250);
  b.db.invoke("Undo");
  assert.deepEqual(b.db.query("SELECT count(*) FROM orbit_large_reviews"), [[1]]);
  await checkReplicas([b, a, c], 0);
  assert.deepEqual(b.db.query("SELECT * FROM orbit_large_reviews"), []);
  assert.deepEqual(progress(b), [0, 0]);
});

test("a grade following a new offline card survives upgrade and withdraws on a rejected creation", async (t) => {
  const { a, b, c, id, add, remove, reopen, at } = await deckFixture(t);
  enlarge(a, id);
  await checkReplicas([a, b, c], 0);
  add(b, "Offline answer ".repeat(10000));
  const [[cid]] = b.db.query("SELECT id FROM cards WHERE did=?", [id]);
  answer(b.db, cid, "EASY", at, 1600);
  assert.deepEqual(
    b.db.query("SELECT count(*) FROM orbit_outbox WHERE octet_length(body)>240*1024"),
    [[2]],
  );
  const [[grade]] = b.db.query("SELECT id FROM orbit_outbox ORDER BY seq DESC LIMIT 1");
  b.db.query("DROP TABLE orbit_large_reviews");
  b.db.close();
  const upgraded = reopen();
  assert.deepEqual(upgraded.db.query("SELECT op FROM orbit_large_reviews"), [[grade]]);
  remove(a);
  await checkReplicas([a, c], 0);
  for (let i = 0; i < 12 && upgraded.status().pending === 2; i++) await step(upgraded);
  assert.equal(upgraded.status().pending, 1);
  assert.deepEqual(upgraded.db.query("SELECT id FROM revlog"), []);
  assert.deepEqual(upgraded.db.query("SELECT id FROM cards WHERE id=?", [cid]), []);
  assert.deepEqual(upgraded.db.query("SELECT op FROM orbit_large_reviews"), [[grade]]);
  await checkReplicas([upgraded, c, a], 2);
  assert.deepEqual(upgraded.db.query("SELECT * FROM orbit_large_reviews"), []);
});

test("a failed final receipt retains the compact counters and retries the exact fragment", async (t) => {
  const {
    a,
    b,
    c,
    ids: [cid],
    at,
    reopen,
  } = await largeDeck(t);
  answer(b.db, cid, "EASY", at, 1900);
  // Advance to the final piece without committing its response locally.
  for (let i = 0; i < 12; i++) {
    const page = await b.exchange(signal());
    const part = page.changes[0];
    if (part.verdict === "staged") {
      b.apply(part.cursor, part);
      continue;
    }
    assert.equal(part.verdict, "accepted");
    const before = b.pending();
    b.db.query(
      "CREATE TEMP TRIGGER interrupt_ack BEFORE UPDATE ON orbit_stream BEGIN SELECT RAISE(ABORT,'disk full'); END",
    );
    assert.throws(() => b.apply(part.cursor, part), /disk full/);
    b.db.query("DROP TRIGGER interrupt_ack");
    b.db.close();
    const restarted = reopen();
    assert.deepEqual(restarted.pending(), before);
    assert.deepEqual(restarted.db.query("SELECT count(*) FROM orbit_large_reviews"), [[1]]);
    assert.deepEqual(progress(restarted), [1, 1900]);
    assert.deepEqual((await restarted.exchange(signal())).changes, page.changes);
    await checkReplicas([restarted, a, c], 0);
    assert.deepEqual(restarted.db.query("SELECT * FROM orbit_large_reviews"), []);
    for (const peer of [a, restarted, c]) {
      assert.deepEqual(progress(peer), [1, 1900]);
      assert.deepEqual(peer.db.query("SELECT cid,ease FROM revlog"), [[cid, 4]]);
    }
    return;
  }
  assert.fail("No final receipt for the fragmented grade");
});
