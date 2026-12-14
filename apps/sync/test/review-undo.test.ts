import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type { CoreCollection } from "../../../packages/anki-core/src/index.ts";
import { studyScheduler } from "../../../packages/anki-renderer/src/node/study/index.ts";
import { setConfig } from "../../../packages/collection/src/native/config.ts";
import { fixture, grade } from "./fixture.ts";

function steps(db: CoreCollection) {
  return db.invoke<{ steps: number[] }>("OrbitReviewSteps").steps;
}

function snapshot(db: CoreCollection) {
  const { name, common } = db.invoke<{
    name: string;
    common: { newStudied: number; millisecondsStudied: number };
  }>("GetDeck", { did: 1 });
  return {
    name,
    newStudied: common.newStudied,
    milliseconds: common.millisecondsStudied,
    history: db.query("SELECT cid, ease, time FROM revlog ORDER BY id"),
    cards: db.query("SELECT id, reps, queue, flags, due FROM cards ORDER BY id"),
  };
}

async function pair(t: TestContext) {
  const { mac, phone, connect, startRelay, config } = fixture(t);
  config.url = (await startRelay()).url;
  const a = connect(mac);
  const b = connect(phone);
  async function send(from: typeof a, to: typeof a) {
    for (const peer of [from, to]) {
      const result = await peer.step(false, AbortSignal.timeout(5000));
      assert.equal(result.conflicts, 0);
      assert.equal(result.pending, 0);
    }
    assert.deepEqual(snapshot(a.db), snapshot(b.db));
  }
  return { mac: a.db, phone: b.db, upload: () => send(a, b), download: () => send(b, a) };
}

test("an unrelated note edit preserves the displayed turn and the local grade receipt", async (t) => {
  const { mac, phone, upload, download } = await pair(t);
  const study = studyScheduler(mac);
  const deckId = 1;
  study.schedulerDeck({ deckId });
  const first = study.schedulerQueue({ deckId })!;
  const entry = study.schedulerGrade({
    deckId,
    cardId: first.cardId,
    turn: first.turn,
    rating: 4,
    elapsedMs: 1210,
  })!;
  const open = study.schedulerQueue({ deckId })!;
  await upload();
  const [[nid]] = phone.query("SELECT nid FROM cards WHERE id NOT IN (?,?)", [
    first.cardId,
    open.cardId,
  ]);
  const note = phone.invoke<{ fields: string[] }>("GetNote", { nid });
  note.fields[0] = "Changed elsewhere";
  phone.invoke("UpdateNotes", { notes: [note] });
  await download();
  assert.equal(study.schedulerQueue({ deckId })?.turn, open.turn);
  assert.equal(study.schedulerLog({ entries: [entry] }).canUndo, true);
  study.schedulerUndo({ entry });
  assert.equal(study.schedulerQueue({ deckId })?.cardId, first.cardId);
  await upload();
  assert.equal(snapshot(phone).history.length, 0);
  assert.deepEqual(mac.invoke<{ fields: string[] }>("GetNote", { nid }).fields, note.fields);
});

test("undo and redo rebase daily totals over a peer's review and deck rename", async (t) => {
  const { mac, phone, upload, download } = await pair(t);
  grade(mac, "easy", 1300);
  const receipt = steps(mac);
  assert.equal(receipt.length, 1);
  await upload();
  grade(phone, "easy", 2700);
  const peer = snapshot(phone).history[1];
  await download();
  assert.deepEqual(steps(mac), receipt);
  mac.invoke("GetQueuedCards", { fetchLimit: 1 });
  mac.invoke("Undo");
  assert.deepEqual(snapshot(mac).history, [peer]);
  assert.equal(snapshot(mac).newStudied, 1);
  assert.equal(snapshot(mac).milliseconds, 2700);
  await upload();
  phone.invoke("RenameDeck", { deckId: 1, newName: "Astronomy" });
  await download();
  mac.invoke("GetQueuedCards", { fetchLimit: 1 });
  mac.invoke("Redo");
  await upload();
  assert.equal(snapshot(phone).name, "Astronomy");
  assert.equal(snapshot(phone).newStudied, 2);
  assert.equal(snapshot(phone).milliseconds, 4000);
  assert.equal(snapshot(phone).history.length, 2);
});

test("a touched card expires its own undo and older steps without skipping a newer review", async (t) => {
  const { mac, phone, upload, download } = await pair(t);
  grade(mac, "easy");
  grade(mac, "easy");
  const [newest, prior] = steps(mac);
  assert(prior);
  await upload();
  const [card] = snapshot(phone).history[0];
  phone.invoke("SetFlag", { cardIds: [card], flag: 3 });
  await download();
  assert.deepEqual(steps(mac), [newest]);
  mac.invoke("Undo");
  assert.throws(() => mac.invoke("Undo"));
  await upload();
  assert.deepEqual(mac.query("SELECT reps, flags FROM cards WHERE id=?", [card]), [[1, 3]]);
  assert.equal(snapshot(mac).history.length, 1);
});

test("a delayed offline undo cannot erase a later accepted review of the same card", async (t) => {
  const { mac, phone, connect, config, startRelay } = fixture(t);
  config.url = (await startRelay()).url;
  const a = connect(mac);
  const b = connect(phone);
  const signal = () => AbortSignal.timeout(5000);
  grade(a.db, "easy");
  await a.step(false, signal());
  await b.step(false, signal());
  const [[cid]] = snapshot(b.db).history;
  const states = b.db.invoke<{ current: object; good: object }>("GetSchedulingStates", { cid });
  b.db.invoke("AnswerCard", {
    cardId: cid,
    currentState: states.current,
    newState: states.good,
    rating: "GOOD",
    answeredAtMillis: String(Date.now() + 1000),
    millisecondsTaken: 2170,
  });
  await b.step(false, signal());
  // The disconnected device still sees only the first answer.
  a.db.invoke("Undo");
  assert.equal(snapshot(a.db).history.length, 0);
  const page = await a.exchange(signal());
  assert.deepEqual(
    page.changes.map((row) => row.verdict),
    ["accepted", "conflict"],
  );
  await a.step(false, signal());
  await b.step(false, signal());
  assert.equal(a.status().pending, 0);
  assert.equal(a.status().conflicts, 1);
  assert.deepEqual(snapshot(a.db), snapshot(b.db));
  assert.equal(snapshot(a.db).history.length, 2);
  assert.throws(() => a.db.invoke("Redo"));
});

test("a remote scheduling policy expires grade undo without erasing the review", async (t) => {
  const { mac, phone, upload, download } = await pair(t);
  grade(mac, "good");
  await upload();
  assert.equal(steps(mac).length, 1);
  const before = snapshot(mac);
  setConfig(phone, "collapseTime", 600, true);
  await download();
  assert.deepEqual(steps(mac), []);
  assert.deepEqual(snapshot(mac), before);
});
