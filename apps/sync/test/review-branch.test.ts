import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type { CoreCollection } from "../../../packages/anki-core/src/index.ts";
import { fixture, answer } from "./fixture.ts";

function snapshot(db: CoreCollection) {
  const { common } = db.invoke<{ common: { newStudied: number; millisecondsStudied: number } }>(
    "GetDeck",
    { did: 1 },
  );
  return {
    newStudied: common.newStudied,
    ms: common.millisecondsStudied,
    log: db.query("SELECT id,cid,ease,time FROM revlog ORDER BY id"),
    cards: db.query("SELECT id,reps,queue,due,ivl,left,data FROM cards ORDER BY id"),
  };
}

const signal = () => AbortSignal.timeout(5000);
async function race(t: TestContext) {
  const { mac, phone, config, startRelay, connect } = fixture(t);
  config.url = (await startRelay()).url;
  const a = connect(mac),
    b = connect(phone);
  const [[cid], [other], [last]] = a.db.query("SELECT id FROM cards ORDER BY due");
  // The losing phone did more work before reconnecting, including an
  // unrelated review between two steps of the first card.
  const now = Date.now() - 10000;
  answer(a.db, cid, "EASY", now + 3000, 1700);
  answer(b.db, cid, "AGAIN", now, 800);
  answer(b.db, other, "GOOD", now + 1000, 1100);
  answer(b.db, cid, "GOOD", now + 2000, 1200);
  const retained = snapshot(b.db);
  await a.step(false, signal());
  assert.deepEqual(
    (await b.exchange(signal())).changes.map((p) => p.verdict),
    ["accepted", "conflict", "accepted", "conflict"],
  );
  await b.step(false, signal());
  await a.step(false, signal());
  assert.deepEqual(snapshot(a.db), snapshot(b.db));
  assert.equal(snapshot(a.db).ms, 2800);
  assert.equal(snapshot(a.db).log.length, 2);
  assert.deepEqual(a.inspect(null), b.inspect(null));
  const page = a.inspect(null);
  assert.equal(page.total, 1);
  assert.equal(page.entries.length, 1);
  assert.deepEqual(a.inspect(null, Number(cid)), page);
  assert.equal(b.inspect(null, Number(other)).total, 0);
  const [entry] = page.entries;
  assert.equal(entry.current?.rating, 4);
  assert.deepEqual(
    entry.retainedReviews?.map((r) => r.rating),
    [1, 3],
  );
  assert(entry.canRestore);
  return { a, b, entry, cid, last, now, retained, connect, phone };
}

test("restore a linked sequence of rejected offline answers with one durable server decision", async (t) => {
  const { a, b, entry, retained, connect, phone } = await race(t);
  const receipt = b.resolve({ ...entry, choice: "restore" });
  assert.equal(receipt.remaining, 0);
  assert.equal(receipt.pending, 1);
  assert.deepEqual(snapshot(b.db), retained);
  b.db.close();
  const reopened = connect(phone);
  assert.deepEqual(snapshot(reopened.db), retained);
  const decision = await reopened.exchange(signal());
  assert.equal(decision.changes[0].verdict, "accepted");
  assert.deepEqual(await reopened.exchange(signal()), decision);
  for (const peer of [reopened, a]) {
    await peer.step(false, signal());
    assert.deepEqual(snapshot(peer.db), retained);
    assert.equal(peer.status().conflicts, 0);
    assert.deepEqual(peer.db.query("SELECT count(*) FROM orbit_conflicts"), [[2]]);
    assert.deepEqual(peer.db.query("SELECT count(*) FROM orbit_resolutions"), [[2]]);
  }
});

test("a later answer invalidates the whole offline choice while preserving the alternative", async (t) => {
  const { a, b, entry, cid, now } = await race(t);
  b.resolve({ ...entry, choice: "restore" });
  answer(a.db, cid, "GOOD", now + 5000, 2200);
  const latest = snapshot(a.db);
  await a.step(false, signal());
  const page = await b.exchange(signal());
  assert.deepEqual(
    page.changes.map((c) => c.verdict),
    ["accepted", "conflict"],
  );
  for (const peer of [b, a]) {
    await peer.step(false, signal());
    assert.deepEqual(snapshot(peer.db), latest);
    assert.equal(peer.status().conflicts, 1);
    const [current] = peer.inspect(null).entries;
    assert.equal(current.canRestore, false);
    assert.deepEqual(peer.inspect(null, Number(cid)).entries, [current]);
    assert.deepEqual(current.retainedReviews, entry.retainedReviews);
    assert.throws(() => peer.resolve({ ...current, choice: "restore" }));
    assert.deepEqual(peer.db.query("SELECT count(*) FROM orbit_resolutions"), [[0]]);
  }
});

test("a concurrent review elsewhere in the deck survives the restored sequence", async (t) => {
  const { a, b, entry, last, now, retained } = await race(t);
  b.resolve({ ...entry, choice: "restore" });
  answer(a.db, last, "EASY", now + 4000, 1900);
  await a.step(false, signal());
  const page = await b.exchange(signal());
  assert.deepEqual(
    page.changes.map((c) => c.verdict),
    ["accepted", "accepted"],
  );
  for (const peer of [b, a]) {
    await peer.step(false, signal());
    const result = snapshot(peer.db);
    assert.equal(result.newStudied, 3);
    assert.equal(result.ms, retained.ms + 1900);
    assert.equal(result.log.length, 4);
    assert.deepEqual(result.log.slice(0, 3), retained.log);
    assert.equal(peer.status().conflicts, 0);
  }
  assert.deepEqual(snapshot(a.db), snapshot(b.db));
});

test("a failed branch save rolls back every rating, counter and resolution", async (t) => {
  const { a, b, entry } = await race(t);
  const before = snapshot(a.db);
  a.db.query(
    "CREATE TEMP TRIGGER full_disk BEFORE INSERT ON orbit_outbox BEGIN SELECT RAISE(ABORT,'full disk'); END",
  );
  assert.throws(() => a.resolve({ ...entry, choice: "restore" }));
  assert.deepEqual(snapshot(a.db), before);
  assert.deepEqual(a.inspect(null), b.inspect(null));
  assert.deepEqual(a.db.query("SELECT count(*) FROM orbit_resolutions"), [[0]]);
  assert.equal(a.status().pending, 0);
  b.resolve({ ...entry, choice: "keep" });
  for (const peer of [b, a]) {
    await peer.step(false, signal());
    assert.equal(peer.status().conflicts, 0);
    assert.deepEqual(snapshot(peer.db), before);
    assert.deepEqual(peer.db.query("SELECT count(*) FROM orbit_resolutions"), [[2]]);
  }
});

test("upgrading an existing paired profile links archived packets without a download", async (t) => {
  const { a, b, connect, phone } = await race(t);
  b.db.query("DROP TABLE orbit_review_links");
  b.db.close();
  const upgraded = connect(phone);
  assert.deepEqual(upgraded.inspect(null), a.inspect(null));
  assert.deepEqual(upgraded.status(), a.status());
});

test("a separate flag change on the same card survives a delayed restore", async (t) => {
  const { a, b, entry, cid, retained } = await race(t);
  b.resolve({ ...entry, choice: "restore" });
  a.db.invoke("SetFlag", { cardIds: [cid], flag: 3 });
  await a.step(false, signal());
  for (const peer of [b, a]) {
    await peer.step(false, signal());
    assert.deepEqual(peer.db.query("SELECT flags FROM cards WHERE id=?", [cid]), [[3]]);
    assert.deepEqual(snapshot(peer.db), retained);
    assert.equal(peer.status().conflicts, 0);
  }
});

test("the first server decision covers the entire sequence despite a simultaneous restore", async (t) => {
  const { a, b, entry } = await race(t);
  const before = snapshot(a.db);
  b.resolve({ ...entry, choice: "restore" });
  a.resolve({ ...entry, choice: "keep" });
  await a.step(false, signal());
  const page = await b.exchange(signal());
  assert.deepEqual(
    page.changes.map((c) => c.verdict),
    ["accepted", "conflict"],
  );
  for (const peer of [b, a]) {
    await peer.step(false, signal());
    assert.deepEqual(snapshot(peer.db), before);
    assert.equal(peer.status().conflicts, 0);
    assert.deepEqual(peer.db.query("SELECT choice FROM orbit_resolutions"), [["keep"], ["keep"]]);
  }
});

test("an unseen later step remains available when another device kept only the prefix", async (t) => {
  const { mac, phone, config, startRelay, connect } = fixture(t);
  config.url = (await startRelay()).url;
  const a = connect(mac),
    b = connect(phone);
  const [[cid]] = a.db.query("SELECT id FROM cards ORDER BY due LIMIT 1");
  const now = Date.now() - 3000;
  answer(a.db, cid, "EASY", now, 700);
  answer(b.db, cid, "AGAIN", now + 1000, 800);
  await a.step(false, signal());
  await b.exchange(signal());
  await a.step(false, signal());
  const [first] = a.inspect(null).entries;
  a.resolve({ ...first, choice: "keep" });
  answer(b.db, cid, "GOOD", now + 2000, 900);
  await b.step(false, signal());
  const [both] = b.inspect(null).entries;
  assert.equal(both.retainedReviews?.length, 2);
  assert.throws(() => b.resolve({ ...first, choice: "restore" }));
  await a.step(false, signal());
  await b.step(false, signal());
  for (const peer of [a, b]) {
    const page = peer.inspect(null);
    assert.equal(page.total, 1);
    assert.equal(page.entries[0].id, both.id);
    assert.equal(page.entries[0].canRestore, false);
    assert.equal(page.entries[0].retained?.rating, 3);
    assert.equal(page.entries[0].retainedReviews, undefined);
    assert.throws(() => peer.resolve({ ...both, choice: "keep" }));
    assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[4]]);
  }
});
