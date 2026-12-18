import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { studyScheduler } from "../../../packages/anki-renderer/src/node/study/index.ts";
import { devices } from "./three-devices.ts";
import { answer } from "./fixture.ts";

const signal = () => AbortSignal.timeout(5000);

async function compare(t: TestContext) {
  const { a, b, c, ids, at, reopen } = await devices(t);
  const scheduler = studyScheduler(b.db);
  const deckId = 1;
  scheduler.schedulerDeck({ deckId });
  const { cardId, turn } = scheduler.schedulerQueue({ deckId })!;
  const clock = t.mock.method(Date, "now", () => at);
  const entry = scheduler.schedulerGrade({ deckId, cardId, turn, rating: 3, elapsedMs: 1234 });
  clock.mock.restore();
  assert(entry);
  const other = ids.find((id) => id !== cardId)!;
  // A third device owns the original millisecond, even after restoration.
  answer(c.db, other, "EASY", at, 1600);
  answer(a.db, cardId, "EASY", at + 2000, 1800);
  for (const peer of [c, a, b, c, a]) await peer.step(false, signal());
  const [alternative] = c.inspect(null).entries;
  assert(alternative.canRestore);
  const log = (peer: typeof b) => studyScheduler(peer.db).schedulerLog({ entries: [entry] });
  assert.deepEqual(log(b), { entries: [], canUndo: false, retainedAnswers: 1 });
  return { a, b, c, entry, log, alternative, at, other, scheduler, reopen };
}

test("a remote restore credits the original session at its relocated timestamp", async (t) => {
  const { a, b, c, entry, log, alternative, at, other, scheduler, reopen } = await compare(t);
  c.resolve({ ...alternative, choice: "restore" });
  for (const peer of [c, b, a]) {
    await peer.step(false, signal());
    assert.deepEqual(peer.db.query("SELECT id,cid,ease FROM revlog ORDER BY id"), [
      [at, other, 4],
      [at + 1, entry.cardId, 3],
    ]);
    assert.deepEqual(log(peer), { entries: [entry], canUndo: false });
  }
  assert.throws(() => scheduler.schedulerUndo({ entry }), /Another collection change/);
  assert.deepEqual(scheduler.schedulerLog({ entries: [{ ...entry, id: at + 1 }] }).entries, []);
  b.db.close();
  assert.deepEqual(log(reopen()), { entries: [entry], canUndo: false });
});

test("an offline restore counts across restart until a competing keep wins on the server", async (t) => {
  const { a, b, entry, log, alternative, reopen } = await compare(t);
  b.resolve({ ...alternative, choice: "restore" });
  assert.deepEqual(log(b), { entries: [entry], canUndo: false });
  b.db.close();
  const restarted = reopen();
  assert.deepEqual(log(restarted), { entries: [entry], canUndo: false });
  a.resolve({ ...alternative, choice: "keep" });
  await a.step(false, signal());
  await restarted.step(false, signal());
  assert.deepEqual(log(restarted), { entries: [], canUndo: false });
  assert.equal(restarted.status().conflicts, 0);
});

test("replacing an identical first step transfers credit exactly once for the linked sequence", async (t) => {
  const {
    a,
    b,
    c,
    ids: [cardId],
    at,
  } = await devices(t);
  for (const device of [a, b]) answer(device.db, cardId, "AGAIN", at, 800);
  answer(b.db, cardId, "GOOD", at + 1000, 900);
  const first = { id: at, cardId, rating: 1, step: 1 };
  const [winner] = (await a.pending()).packets;
  const [start, end] = (await b.pending()).packets;
  const accepted = { ...first, operationId: winner.id };
  const branch = [
    { ...first, operationId: start.id },
    { id: at + 1000, cardId, rating: 3, step: 2, operationId: end.id },
  ];
  for (const peer of [a, b, c, a]) await peer.step(false, signal());
  const [item] = c.inspect(null).entries;
  assert(item.canRestore);
  c.resolve({ ...item, choice: "restore" });
  for (const peer of [c, a, b]) {
    await peer.step(false, signal());
    const scheduler = studyScheduler(peer.db);
    assert.deepEqual(scheduler.schedulerLog({ entries: [accepted] }), {
      entries: [],
      canUndo: false,
    });
    assert.deepEqual(scheduler.schedulerLog({ entries: branch }), {
      entries: branch,
      canUndo: false,
    });
    assert.deepEqual(peer.db.query("SELECT id,ease FROM revlog ORDER BY id"), [
      [at, 1],
      [at + 1000, 3],
    ]);
  }
});

test("an earlier grade with a fast clock cannot hide the server's actual winning turn", async (t) => {
  const {
    a,
    b,
    c,
    ids: [cid],
    at,
  } = await devices(t);
  const future = at + 86400000;
  answer(c.db, cid, "AGAIN", future, 900);
  for (const peer of [c, a, b]) await peer.step(false, signal());
  answer(a.db, cid, "EASY", at, 1100);
  answer(b.db, cid, "GOOD", at + 1000, 1200);
  for (const peer of [a, b, c, a]) await peer.step(false, signal());
  const [item] = b.inspect(null).entries;
  assert.equal(item.current?.rating, 4);
  assert(item.canRestore);
  b.resolve({ ...item, choice: "restore" });
  for (const peer of [b, a, c]) {
    await peer.step(false, signal());
    assert.deepEqual(peer.db.query("SELECT id,ease FROM revlog ORDER BY id"), [
      [at + 1000, 3],
      [future, 1],
    ]);
  }
});

test("a local upgrade rebuilds both queued and accepted restore receipts from encrypted history", async (t) => {
  const { b, entry, log, alternative, reopen } = await compare(t);
  b.resolve({ ...alternative, choice: "restore" });
  let current = b;
  for (const pending of [1, 0]) {
    current.db.query("DROP TABLE orbit_review_restores");
    current.db.close();
    current = reopen();
    assert.equal(current.status().pending, pending);
    assert.deepEqual(log(current), { entries: [entry], canUndo: false });
    await current.step(false, signal());
  }
});

test("a later accepted grade moves a stale offline restore back to comparison", async (t) => {
  const { a, b, entry, log, alternative, at } = await compare(t);
  b.resolve({ ...alternative, choice: "restore" });
  assert.deepEqual(log(b), { entries: [entry], canUndo: false });
  answer(a.db, entry.cardId, "GOOD", at + 3000, 1300);
  for (const peer of [a, b, a]) await peer.step(false, signal());
  for (const peer of [a, b]) {
    assert.deepEqual(log(peer), { entries: [], canUndo: false, retainedAnswers: 1 });
    assert.equal(peer.inspect(null).entries[0].canRestore, false);
    assert.deepEqual(
      peer.db.query("SELECT id,ease FROM revlog WHERE cid=? ORDER BY id", [entry.cardId]),
      [
        [at + 2000, 4],
        [at + 3000, 3],
      ],
    );
  }
});
