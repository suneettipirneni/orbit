import assert from "node:assert/strict";
import test from "node:test";
import { studyScheduler } from "../../../packages/anki-renderer/src/node/study/index.ts";
import { checkReplicas, deckFixture, signal, step } from "./deck-fixture.ts";
import { answer } from "./fixture.ts";
import { devices } from "./three-devices.ts";

type Peer = Awaited<ReturnType<typeof devices>>["b"];

// An apply boundary is also a crash boundary. The scheduler and renderer
// can run before the next page arrives, potentially days later.
function consistent(peer: Peer) {
  assert.deepEqual(
    peer.db.query(
      "SELECT id FROM cards WHERE nid NOT IN (SELECT id FROM notes) OR did NOT IN (SELECT id FROM decks)",
    ),
    [],
  );
}

function progress(peer: Peer) {
  const { common } = peer.db.invoke<{
    common: { newStudied: number; millisecondsStudied: number };
  }>("GetDeck", { did: 1 });
  return [common.newStudied, common.millisecondsStudied];
}

test("a confirmed note deletion retires a pending offline grade from the queue across restart", async (t) => {
  const { a, b, c, reopen } = await devices(t);
  const deckId = 1;
  const scheduler = studyScheduler(b.db);
  scheduler.schedulerDeck({ deckId });
  const { cardId, turn } = scheduler.schedulerQueue({ deckId })!;
  const [[nid]] = a.db.query("SELECT nid FROM cards WHERE id=?", [cardId]);
  a.db.invoke("RemoveNotes", { noteIds: [nid] });
  const entry = scheduler.schedulerGrade({ deckId, cardId, turn, rating: 1, elapsedMs: 1200 });
  assert(entry);
  const pending = b.pending().packets;
  await step(a);
  const { changes } = await b.exchange(signal());
  assert.deepEqual(
    changes.map((c) => c.verdict),
    ["accepted", "conflict"],
  );
  const deletion = changes[0];
  const { changed } = b.apply(deletion.cursor, deletion);
  consistent(b);
  assert(changed.includes("cards:[" + cardId + "]"));
  assert.deepEqual(b.db.query("SELECT id FROM cards WHERE id=?", [cardId]), []);
  assert.deepEqual(b.pending().packets, pending);
  assert.deepEqual(b.db.query("SELECT * FROM revlog"), []);
  assert.deepEqual(progress(b), [0, 0]);
  assert.equal(scheduler.schedulerLog({ entries: [entry] }).canUndo, false);
  b.db.close();
  const restored = reopen();
  consistent(restored);
  const current = studyScheduler(restored.db);
  current.schedulerDeck({ deckId });
  assert.notEqual(current.schedulerQueue({ deckId })?.cardId, cardId);
  await checkReplicas([restored, a, c], 1);
  for (const peer of [a, restored, c]) {
    assert.deepEqual(peer.db.query("SELECT * FROM revlog"), []);
    const [alternative] = peer.inspect(null).entries;
    assert.equal(alternative.retained?.rating, 1);
    assert.equal(alternative.canRestore, false);
    assert.deepEqual(peer.db.query("SELECT * FROM orbit_shadow"), []);
  }
});

test("a rejected offline addition cannot leave a graded card without a note between echoes", async (t) => {
  const { a, b, c, id, remove, add, at, reopen } = await deckFixture(t);
  remove(a);
  add(b);
  const [[cid]] = b.db.query("SELECT id FROM cards WHERE did=?", [id]);
  answer(b.db, cid, "GOOD", at, 1450);
  await step(a);
  const { changes } = await b.exchange(signal());
  assert.deepEqual(
    changes.map((c) => c.verdict),
    ["accepted", "conflict", "conflict"],
  );
  for (const row of changes.slice(0, 2)) {
    b.apply(row.cursor, row);
    consistent(b);
  }
  assert.deepEqual(b.db.query("SELECT id FROM cards WHERE id=?", [cid]), []);
  assert.equal(b.status().pending, 1);
  b.db.close();
  const restarted = reopen();
  consistent(restarted);
  await checkReplicas([restarted, a, c], 2);
  assert.deepEqual(
    restarted.inspect(null).entries.map((e) => e.kind),
    ["review", "note"],
  );
});

test("linked learning steps stop counting at deletion without disturbing another offline review", async (t) => {
  const {
    a,
    b,
    c,
    ids: [cid, other],
    at,
    reopen,
  } = await devices(t);
  const [[nid]] = a.db.query("SELECT nid FROM cards WHERE id=?", [cid]);
  a.db.invoke("RemoveNotes", { noteIds: [nid] });
  answer(b.db, cid, "AGAIN", at, 1100);
  answer(b.db, other, "EASY", at + 1000, 1300);
  answer(b.db, cid, "GOOD", at + 2000, 1700);
  assert.deepEqual(progress(b), [2, 4100]);
  const pending = b.pending().packets;
  await step(a);
  const { changes } = await b.exchange(signal());
  assert.deepEqual(
    changes.map((v) => v.verdict),
    ["accepted", "conflict", "accepted", "conflict"],
  );
  b.apply(changes[0].cursor, changes[0]);
  assert.deepEqual(b.pending().packets, pending);
  b.db.close();
  const reopened = reopen();
  for (const row of changes.slice(1)) {
    consistent(reopened);
    assert.deepEqual(progress(reopened), [1, 1300]);
    assert.deepEqual(reopened.db.query("SELECT id,cid FROM revlog"), [[at + 1000, other]]);
    reopened.apply(row.cursor, row);
  }
  await checkReplicas([reopened, a, c], 1);
  assert.deepEqual(
    reopened.inspect(null).entries[0].retainedReviews?.map((r) => r.rating),
    [1, 3],
  );
});

test("an own deletion receipt does not erase a later offline undo", async (t) => {
  const {
    a,
    b,
    c,
    ids: [cid],
    reopen,
  } = await devices(t);
  const [[nid]] = b.db.query("SELECT nid FROM cards WHERE id=?", [cid]);
  b.db.invoke("RemoveNotes", { noteIds: [nid] });
  b.db.invoke("Undo");
  const { changes } = await b.exchange(signal());
  assert.deepEqual(
    changes.map((row) => row.verdict),
    ["accepted", "accepted"],
  );
  b.apply(changes[0].cursor, changes[0]);
  b.db.close();
  const restored = reopen();
  consistent(restored);
  assert.deepEqual(restored.db.query("SELECT nid FROM cards WHERE id=?", [cid]), [[nid]]);
  await checkReplicas([restored, a, c], 0);
});

test("removing the open deck finishes its queue without switching study to Default", async (t) => {
  const { a, b, c, move, remove, ids, id } = await deckFixture(t);
  move(a, ids[0]);
  await checkReplicas([a, b, c], 0);
  const scheduler = studyScheduler(b.db, () => {});
  scheduler.schedulerDeck({ deckId: id });
  const open = scheduler.schedulerQueue({ deckId: id })!;
  assert.equal(open.cardId, ids[0]);
  remove(a);
  await step(a);
  const {
    changes: [deleted],
  } = await b.exchange(signal());
  const { changed } = b.apply(deleted.cursor, deleted);
  scheduler.invalidateReview(changed);
  assert.throws(() =>
    scheduler.schedulerGrade({
      deckId: id,
      cardId: open.cardId,
      turn: open.turn,
      rating: 4,
      elapsedMs: 1500,
    }),
  );
  assert.equal(scheduler.schedulerQueue({ deckId: id }), null);
  assert.deepEqual(b.db.query("SELECT id FROM revlog"), []);
  scheduler.schedulerDeck({ deckId: 1 });
  assert(scheduler.schedulerQueue({ deckId: 1 }));
});

test("a peer deletion preserves the later unrelated grade and its undo", async (t) => {
  const { a, b, c } = await devices(t);
  const deckId = 1;
  const scheduler = studyScheduler(b.db);
  scheduler.schedulerDeck({ deckId });
  const grade = () => {
    const { cardId, turn } = scheduler.schedulerQueue({ deckId })!;
    return scheduler.schedulerGrade({ deckId, cardId, turn, rating: 4, elapsedMs: 1250 })!;
  };
  const removed = grade();
  const other = grade();
  const [[nid]] = a.db.query("SELECT nid FROM cards WHERE id=?", [removed.cardId]);
  a.db.invoke("RemoveNotes", { noteIds: [nid] });
  await step(a);
  const {
    changes: [deletion],
  } = await b.exchange(signal());
  b.apply(deletion.cursor, deletion);
  assert.deepEqual(progress(b), [1, 1250]);
  assert.deepEqual(scheduler.schedulerLog({ entries: [removed, other] }), {
    entries: [other],
    canUndo: true,
  });
  scheduler.schedulerUndo({ entry: other });
  assert.deepEqual(progress(b), [0, 0]);
  await checkReplicas([b, a, c], 1);
  assert.deepEqual(b.db.query("SELECT id FROM revlog"), []);
  assert.deepEqual(progress(b), [0, 0]);
});

test("an interrupted deletion rolls back the card, grade, progress and cursor together", async (t) => {
  const {
    a,
    b,
    c,
    ids: [cid],
    at,
  } = await devices(t);
  const [[nid]] = a.db.query("SELECT nid FROM cards WHERE id=?", [cid]);
  a.db.invoke("RemoveNotes", { noteIds: [nid] });
  answer(b.db, cid, "GOOD", at, 1300);
  await step(a);
  const {
    changes: [deletion],
  } = await b.exchange(signal());
  const before = b.pending();
  b.db.query(
    "CREATE TEMP TRIGGER interrupt_review BEFORE DELETE ON revlog BEGIN SELECT RAISE(ABORT,'disk full'); END",
  );
  assert.throws(() => b.apply(deletion.cursor, deletion), /disk full/);
  b.db.query("DROP TRIGGER interrupt_review");
  consistent(b);
  assert.deepEqual(b.pending(), before);
  assert.deepEqual(progress(b), [1, 1300]);
  assert.deepEqual(b.db.query("SELECT id,cid FROM revlog"), [[at, cid]]);
  assert.deepEqual(b.db.query("SELECT nid FROM cards WHERE id=?", [cid]), [[nid]]);
  await checkReplicas([b, a, c], 1);
  assert.deepEqual(b.db.query("SELECT id FROM revlog"), []);
  assert.deepEqual(progress(b), [0, 0]);
});
