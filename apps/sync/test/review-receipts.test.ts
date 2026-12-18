import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { studyScheduler } from "../../../packages/anki-renderer/src/node/study/index.ts";
import { StudySession } from "../../api/src/study/session.ts";
import { devices } from "./three-devices.ts";
import { answer } from "./fixture.ts";

const signal = () => AbortSignal.timeout(5000);

// Freeze just the wall clock sampled by the UI, leaving Anki, network
// deadlines and the peer's clock untouched.
async function offlineGrade(t: TestContext, competing: boolean) {
  const { a, b, c, ids, at } = await devices(t);
  const deckId = 1;
  const scheduler = studyScheduler(b.db);
  const session = new StudySession(scheduler.schedulerDeck({ deckId }));
  const { cardId, turn } = scheduler.schedulerQueue({ deckId })!;
  const other = competing ? cardId : ids.find((id) => id !== cardId)!;
  const clock = t.mock.method(Date, "now", () => at);
  const entry = scheduler.schedulerGrade({ deckId, cardId, turn, rating: 4, elapsedMs: 1234 });
  clock.mock.restore();
  assert(entry);
  session.entries.push(entry);
  const summary = () => {
    const result = scheduler.schedulerLog({ entries: session.entries });
    return session.summary(result.entries, result.canUndo, result.retainedAnswers);
  };
  assert.deepEqual(summary().ratings, [0, 0, 0, 1]);
  assert.equal(summary().canUndo, true);
  answer(a.db, other, "EASY", at, 1234);
  for (const peer of [a, b, c, a]) await peer.step(false, signal());
  return { a, b, c, at, cardId, other, entry, scheduler, summary };
}

test("session summary and undo follow the accepted grade after server-ordered relocation", async (t) => {
  const { a, b, c, at, cardId, other, scheduler, entry, summary } = await offlineGrade(t, false);
  assert.deepEqual(b.db.query("SELECT id,cid FROM revlog ORDER BY id"), [
    [at, other],
    [at + 1, cardId],
  ]);
  assert.deepEqual(summary().ratings, [0, 0, 0, 1]);
  assert.equal(summary().canUndo, true);
  const forged = { ...entry, operationId: "0".repeat(24) };
  assert.deepEqual(scheduler.schedulerLog({ entries: [forged] }), { entries: [], canUndo: false });
  assert.throws(() => scheduler.schedulerUndo({ entry: forged }), /Another collection change/);
  scheduler.schedulerUndo({ entry });
  assert.equal(summary().uniqueCards, 0);
  for (const peer of [b, c, a]) {
    await peer.step(false, signal());
    assert.deepEqual(peer.db.query("SELECT id,cid FROM revlog"), [[at, other]]);
    assert.equal(peer.status().conflicts, 0);
  }
});

test("a rejected grade cannot claim a peer's identical answer or undo it", async (t) => {
  const { a, b, scheduler, entry, summary } = await offlineGrade(t, true);
  assert.equal(b.status().conflicts, 1);
  assert.deepEqual(b.db.invoke("OrbitReviewSteps"), { steps: [] });
  assert.equal(summary().uniqueCards, 0);
  assert.equal(summary().canUndo, false);
  assert.equal(summary().retainedAnswers, 1);
  assert.throws(() => scheduler.schedulerUndo({ entry }), /Another collection change/);
  assert.deepEqual(b.db.query("SELECT ease,time FROM revlog"), [[4, 1234]]);
  const [alternative] = a.inspect(null).entries;
  a.resolve({ ...alternative, choice: "keep" });
  for (const peer of [a, b]) await peer.step(false, signal());
  assert.equal(summary().retainedAnswers, undefined);
  assert.equal(summary().uniqueCards, 0);
  assert.equal(summary().canUndo, false);
});

test("two same-session answers remain attributable through a partial replay and restart", async (t) => {
  const { a, b, at, ids, reopen } = await devices(t);
  const scheduler = studyScheduler(b.db);
  const deckId = 1;
  scheduler.schedulerDeck({ deckId });
  const entries = [0, 1].map((i) => {
    const card = scheduler.schedulerQueue({ deckId })!;
    const clock = t.mock.method(Date, "now", () => at + i);
    const entry = scheduler.schedulerGrade({
      deckId,
      cardId: card.cardId,
      turn: card.turn,
      rating: 4,
      elapsedMs: 1500,
    });
    clock.mock.restore();
    assert(entry);
    return entry;
  });
  const other = ids.find((id) => entries.every((entry) => entry.cardId !== id))!;
  answer(a.db, other, "EASY", at, 1300);
  await a.step(false, signal());
  const { changes } = await b.exchange(signal());
  assert.equal(changes.length, 3);
  for (const packet of changes.slice(0, 2)) b.apply(packet.cursor, packet);
  // The first local grade moved forward one millisecond. The second still occupies
  // that millisecond while it waits for the next ordered acknowledgement.
  assert.equal(b.status().pending, 1);
  assert.deepEqual(scheduler.schedulerLog({ entries }).entries, entries);
  b.db.close();
  const restarted = reopen();
  const fresh = studyScheduler(restarted.db);
  assert.deepEqual(fresh.schedulerLog({ entries }), { entries, canUndo: false });
  await restarted.step(false, signal());
  // Duplicate receipts on either side of a native batch boundary count once.
  assert.deepEqual(fresh.schedulerLog({ entries: Array(251).fill(entries).flat() }), {
    entries,
    canUndo: false,
  });
  assert.deepEqual(restarted.db.query("SELECT id,cid FROM revlog ORDER BY id"), [
    [at, other],
    [at + 1, entries[0].cardId],
    [at + 2, entries[1].cardId],
  ]);
  assert.throws(() => fresh.schedulerUndo({ entry: entries[1] }), /Another collection change/);
});
