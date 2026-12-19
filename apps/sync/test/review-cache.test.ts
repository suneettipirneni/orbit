import assert from "node:assert/strict";
import { copyFileSync } from "node:fs";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { openCollection } from "../../../packages/anki-core/src/index.ts";
import { checkReplicas, signal, step } from "./deck-fixture.ts";
import { answer, fixture } from "./fixture.ts";
import { devices } from "./three-devices.ts";

// Earlier versions of CardStats filled in a missing last-review timestamp
// outside a transaction. Quit before the next save and only this device
// has the extra field. The current reader must leave the row untouched.
// Seed the exact legacy representation before reopening with sync enabled.
async function upgraded(t: TestContext, override?: string) {
  const group = await devices(t);
  const {
    b,
    ids: [cid],
    reopen,
  } = group;
  const path = b.db.databasePath;
  b.db.close();
  {
    using old = openCollection(path);
    old.invoke("CardStats", { cid });
    assert.deepEqual(old.query("SELECT data FROM cards WHERE id=?", [cid]), [["{}"]]);
    old.query("UPDATE cards SET data=json_set(data,'$.lrt',0) WHERE id=?", [cid]);
    assert.deepEqual(old.query("SELECT data FROM cards WHERE id=?", [cid]), [['{"lrt":0}']]);
    if (override) old.query("UPDATE cards SET data=? WHERE id=?", [override, cid]);
  }
  const phone = reopen();
  assert.deepEqual(phone.status(), { cursor: 0, pending: 0, conflicts: 0 });
  return { ...group, b: phone, cid };
}

test("a pre-upgrade statistics read cannot block an incoming accepted grade", async (t) => {
  const { a, b, c, cid, at } = await upgraded(t);
  answer(a.db, cid, "GOOD", at, 1200);
  await step(a);
  const { changes } = await b.exchange(signal());
  assert.equal(changes[0].verdict, "accepted");
  b.apply(changes[0].cursor, changes[0]);
  assert.deepEqual(b.db.query("SELECT cid,ease,time FROM revlog"), [[cid, 3, 1200]]);
  await checkReplicas([a, b, c], 0);
});

test("a grade sent from a previously cached card survives restart and a later undo", async (t) => {
  const { a, b, c, cid, at, reopen } = await upgraded(t);
  answer(b.db, cid, "EASY", at, 800);
  const queued = b.pending();
  b.db.close();
  const phone = reopen();
  assert.deepEqual(phone.pending(), queued);
  await checkReplicas([phone, c, a], 0);
  assert.deepEqual(c.db.query("SELECT cid,ease FROM revlog"), [[cid, 4]]);
  answer(phone.db, cid, "GOOD", at + 2500, 900);
  await checkReplicas([phone, c, a], 0);
  phone.db.invoke("Undo");
  await checkReplicas([phone, a, c], 0);
  assert.deepEqual(c.db.query("SELECT cid,ease FROM revlog"), [[cid, 4]]);
});

test("a losing cached grade remains restorable without counting both answers", async (t) => {
  const { a, b, c, cid, at } = await upgraded(t);
  answer(a.db, cid, "EASY", at, 1800);
  answer(b.db, cid, "AGAIN", at + 1000, 700);
  await checkReplicas([a, b, c], 1);
  const [entry] = b.inspect(null).entries;
  assert.equal(entry.current?.rating, 4);
  assert.equal(entry.retained?.rating, 1);
  assert(entry.canRestore);
  b.resolve({ ...entry, choice: "restore" });
  await checkReplicas([b, a, c], 0);
  assert.deepEqual(c.db.query("SELECT cid,ease,time FROM revlog"), [[cid, 1, 700]]);
});

test("an old timestamp from an actual review merges alongside an independent flag", async (t) => {
  const { config, mac, phone, connect, startRelay } = fixture(t);
  config.url = (await startRelay()).url;
  const path = join(mac, "collection.anki2");
  const copy = join(phone, "collection.anki2");
  const at = Date.now() - 60000;
  let cid: number;
  {
    using seed = openCollection(path);
    cid = Number(seed.query("SELECT id FROM cards ORDER BY id LIMIT 1")[0][0]);
    answer(seed, cid, "AGAIN", at, 700);
    seed.query("UPDATE cards SET data=json_remove(data,'$.lrt') WHERE id=?", [cid]);
  }
  copyFileSync(path, copy);
  {
    using old = openCollection(copy);
    const before = old.query("SELECT data FROM cards WHERE id=?", [cid]);
    old.invoke("CardStats", { cid });
    assert.deepEqual(old.query("SELECT data FROM cards WHERE id=?", [cid]), before);
    old.query("UPDATE cards SET data=json_set(data,'$.lrt',?) WHERE id=?", [
      Math.trunc(at / 1000),
      cid,
    ]);
    assert.deepEqual(old.query("SELECT json_extract(data,'$.lrt') FROM cards WHERE id=?", [cid]), [
      [Math.trunc(at / 1000)],
    ]);
  }
  const a = connect(mac),
    b = connect(phone);
  b.db.invoke("SetFlag", { cardIds: [cid], flag: 3 });
  answer(a.db, cid, "GOOD", at + 55000, 1200);
  await checkReplicas([a, b], 0);
  assert.deepEqual(a.db.query("SELECT flags,reps FROM cards WHERE id=?", [cid]), [[3, 2]]);
  assert.deepEqual(a.db.query("SELECT ease FROM revlog ORDER BY id"), [[1], [3]]);
});

for (const data of ['{"lrt":42}', '{"lrt":0,"s":3}']) {
  test("an unverified predecessor keeps the whole grade for inspection with " + data, async (t) => {
    const { a, b, cid, at } = await upgraded(t, data);
    answer(a.db, cid, "GOOD", at, 1200);
    await step(a);
    await step(b);
    assert.equal(b.status().conflicts, 1);
    assert.deepEqual(b.db.query("SELECT data,reps FROM cards WHERE id=?", [cid]), [[data, 0]]);
    assert.deepEqual(b.db.query("SELECT cid FROM revlog"), []);
    assert.equal(b.inspect(null).entries[0].retained?.rating, 3);
  });
}

test("a cached winner and an offline review chain at the same timestamp keep one branch", async (t) => {
  const { a, b, c, cid, at, reopen } = await upgraded(t);
  answer(b.db, cid, "EASY", at, 900);
  answer(a.db, cid, "AGAIN", at, 800);
  answer(a.db, cid, "GOOD", at + 3000, 1200);
  await checkReplicas([b, a, c], 1);
  b.db.close();
  const phone = reopen();
  const [entry] = phone.inspect(null).entries;
  assert.equal(entry.current?.rating, 4);
  assert.deepEqual(
    entry.retainedReviews?.map((r) => r.rating),
    [1, 3],
  );
  assert(entry.canRestore);
  phone.resolve({ ...entry, choice: "restore" });
  await checkReplicas([phone, a, c], 0);
  assert.deepEqual(c.db.query("SELECT id,ease,time FROM revlog ORDER BY id"), [
    [at, 1, 800],
    [at + 3000, 3, 1200],
  ]);
});

// Recreate the state between a local change and its echo. Neither the
// visible unconfirmed grade nor a filtered preview can prove a timestamp.
test("a pending history change verifies the cache against confirmed reviews only", async (t) => {
  const { a, b, cid, at } = await upgraded(t, '{"lrt":123}');
  const hidden = [123000, cid, -1, 3, 5, 1, 2500, 700, 1];
  const preview = [124000, cid, -1, 3, 5, 1, 0, 700, 3];
  for (const row of [hidden, preview]) {
    b.db.query(
      "INSERT INTO orbit_shadow(kind,k,confirmed,pending) VALUES('revlog',json_array(?),?,1)",
      [row[0], JSON.stringify(row)],
    );
  }
  answer(b.db, cid, "AGAIN", at + 3000, 800);
  answer(a.db, cid, "GOOD", at, 900);
  await step(a);
  await step(b);
  assert.equal(b.status().conflicts, 1);
  assert.deepEqual(b.db.query("SELECT id,ease FROM revlog"), [[at, 3]]);
  assert(b.inspect(null).entries[0].canRestore);
});
