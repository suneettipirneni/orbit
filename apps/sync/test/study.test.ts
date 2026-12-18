import assert from "node:assert/strict";
import test from "node:test";
import { libraryCommands } from "../../../packages/collection/src/native/library.ts";
import { studyScheduler } from "../../../packages/anki-renderer/src/node/study/index.ts";
import type { CoreCollection } from "../../../packages/anki-core/src/index.ts";
import { fixture } from "./fixture.ts";

function addBasic(db: CoreCollection, deckId: number, fields: string[], tags: string[] = []) {
  const { ntid } = db.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
  const note = db.invoke<{ fields: string[]; tags: string[] }>("NewNote", { ntid });
  note.fields = fields;
  note.tags = tags;
  db.invoke("AddNote", { note, deckId });
  const [[cardId, nid]] = db.query(
    "SELECT id,nid FROM cards WHERE did=? ORDER BY id DESC LIMIT 1",
    [deckId],
  );
  return { cardId: Number(cardId), nid: Number(nid) };
}

function progress(db: CoreCollection, id: number) {
  const library = libraryCommands(db, "Replica").library();
  const deck = library.decks.find((d) => d.id === id);
  return {
    deck,
    path: deck && db.invoke<{ name: string }>("GetDeck", { did: id }).name,
    reviewed: library.reviewed,
    minutes: library.reviewMinutes,
    cards: db.query(
      "SELECT id,nid,did,type,queue,due,ivl,factor,reps,lapses,left,odue,odid,flags,data FROM cards WHERE did=? ORDER BY id",
      [id],
    ),
    history: db.query("SELECT id,cid,ease,ivl,lastIvl,factor,time,type FROM revlog ORDER BY id"),
  };
}

test("a new nested deck travels with its contents, offline grade, rename, undo and deletion", async (t) => {
  const { mac, phone, connect, startRelay, config } = fixture(t);
  config.url = (await startRelay()).url;
  const a = connect(mac);
  let b = connect(phone);
  const { id } = libraryCommands(a.db, "Mac").createDeck({ name: "Science::Optics" });
  const { cardId, nid } = addBasic(
    a.db,
    id,
    ["<b>Prism</b>", "Dispersion"],
    ["physics", "unit::one"],
  );
  async function exchange(first = a, second = b) {
    for (const device of [first, second, first]) {
      const page = await device.step(false, AbortSignal.timeout(5000));
      assert.equal(page.conflicts, 0);
      assert.equal(page.pending, 0);
    }
    assert.deepEqual(progress(a.db, id), progress(b.db, id));
  }
  await exchange();
  assert.equal(progress(b.db, id).path, "Science::Optics");
  assert.equal(progress(b.db, id).deck?.new, 1);
  const note = b.db.invoke<{ fields: string[]; tags: string[] }>("GetNote", { nid });
  assert.deepEqual(note.fields, ["<b>Prism</b>", "Dispersion"]);
  assert.deepEqual(note.tags, ["physics", "unit::one"]);
  const study = studyScheduler(b.db);
  study.schedulerDeck({ deckId: id });
  const turn = study.schedulerQueue({ deckId: id });
  assert(turn && turn.cardId === cardId);
  const entry = study.schedulerGrade({
    deckId: id,
    turn: turn.turn,
    cardId,
    rating: 4,
    elapsedMs: 32000,
  });
  assert(entry);
  const local = progress(b.db, id);
  assert.equal(local.reviewed, 1);
  assert.equal(local.minutes, 1);
  assert.equal(local.deck?.new, 0);
  assert.equal(local.history[0][1], cardId);
  assert.equal(local.history[0][2], 4);
  assert.equal(local.history[0][6], 32000);
  assert.equal(local.cards[0][8], 1);
  assert(Number(local.cards[0][6]) > 0);
  assert.equal(progress(a.db, id).reviewed, 0);
  await exchange(b, a);
  study.schedulerUndo({ entry });
  await exchange(b, a);
  assert.equal(progress(a.db, id).reviewed, 0);
  assert.equal(progress(a.db, id).deck?.new, 1);

  // Restart with a second unacknowledged answer. The other device can
  // independently rename the deck and correct the back of this same card.
  const restored = study.schedulerQueue({ deckId: id });
  assert(restored);
  study.schedulerGrade({ deckId: id, turn: restored.turn, cardId, rating: 3, elapsedMs: 2100 });
  const offline = progress(b.db, id);
  b.db.close();
  b = connect(phone);
  assert.deepEqual(progress(b.db, id), offline);
  a.db.invoke("RenameDeck", { deckId: id, newName: "Science::Light" });
  note.fields[1] = "<i>Refraction</i>";
  a.db.invoke("UpdateNotes", { notes: [note] });
  await exchange(a, b);
  assert.equal(progress(a.db, id).reviewed, 1);
  assert.equal(progress(a.db, id).path, "Science::Light");
  assert.deepEqual(progress(a.db, id).cards, offline.cards);
  assert.deepEqual(progress(a.db, id).history, offline.history);
  assert.deepEqual(b.db.invoke<{ fields: string[] }>("GetNote", { nid }).fields, note.fields);
  b.db.invoke("RemoveNotes", { noteIds: [nid] });
  await exchange(b, a);
  assert.equal(progress(a.db, id).cards.length, 0);
  a.db.invoke("RemoveDecks", { dids: [id] });
  await exchange(a, b);
  assert.equal(progress(b.db, id).deck, undefined);
});

test("independent reviews in one deck combine daily counts and preserve both schedules", (t) => {
  const { mac, phone, connect } = fixture(t);
  const a = connect(mac),
    b = connect(phone);
  const ids = a.db.query("SELECT id FROM cards ORDER BY id").map((row) => Number(row[0]));
  for (const [device, i] of [
    [a, 0],
    [b, 1],
  ] as const) {
    const states = device.db.invoke<{ current: object; easy: object }>("GetSchedulingStates", {
      cid: ids[i],
    });
    device.db.invoke("AnswerCard", {
      cardId: ids[i],
      currentState: states.current,
      newState: states.easy,
      rating: "EASY",
      answeredAtMillis: String(Date.now() - 1000 + i * 500),
      millisecondsTaken: 17000,
    });
  }
  const packets = [...a.pending().packets, ...b.pending().packets];
  for (const device of [a, b]) {
    packets.forEach((packet, i) => device.apply(i + 1, { ...packet, verdict: "accepted" }));
    assert.equal(device.status().conflicts, 0);
    const report = progress(device.db, 1);
    assert.equal(report.reviewed, 2);
    assert.equal(report.minutes, 1);
    assert.equal(report.deck?.new, 1);
    assert.deepEqual(
      report.cards.map((card) => card[8]),
      [1, 1, 0],
    );
    assert.deepEqual(
      report.history.map((row) => row[1]),
      ids.slice(0, 2),
    );
  }
  assert.deepEqual(progress(a.db, 1), progress(b.db, 1));
});

test("a late offline review from yesterday keeps its history without resetting today's deck limit", (t) => {
  const { mac, phone, connect } = fixture(t);
  // Simulate the same seed opened one study day apart. The relay receives
  // today's result first, then yesterday's answer for a different card.
  const prepare = connect(mac);
  prepare.db.query("UPDATE col SET crt=crt-86400");
  prepare.db.close();
  const today = connect(mac),
    yesterday = connect(phone);
  const ids = today.db.query("SELECT id FROM cards ORDER BY id").map((row) => Number(row[0]));
  for (const [device, i] of [
    [today, 0],
    [yesterday, 1],
  ] as const) {
    const states = device.db.invoke<{ current: object; easy: object }>("GetSchedulingStates", {
      cid: ids[i],
    });
    device.db.invoke("AnswerCard", {
      cardId: ids[i],
      currentState: states.current,
      newState: states.easy,
      rating: "EASY",
      answeredAtMillis: String(Date.now() - 86400000 * i),
      millisecondsTaken: 17000,
    });
  }
  const counters = (db: CoreCollection) =>
    db.invoke<{
      common: { lastDayStudied: number; newStudied: number; millisecondsStudied: number };
    }>("GetDeck", { did: 1 }).common;
  const expected = counters(today.db);
  assert(expected.lastDayStudied > counters(yesterday.db).lastDayStudied);
  const packets = [...today.pending().packets, ...yesterday.pending().packets];
  for (const device of [today, yesterday]) {
    packets.forEach((packet, i) => device.apply(i + 1, { ...packet, verdict: "accepted" }));
    const report = progress(device.db, 1);
    assert.equal(report.history.length, 2);
    assert.equal(report.reviewed, 1);
    assert.equal(device.status().conflicts, 0);
    assert.deepEqual(counters(device.db), expected);
  }
});

test("offline decks with colliding names keep their own cards and do not block later grades", async (t) => {
  const { mac, phone, connect } = fixture(t);
  const a = connect(mac),
    b = connect(phone);
  const make = (db: CoreCollection, name: string, question: string) => {
    const { id } = libraryCommands(db, "Replica").createDeck({ name });
    const { cardId } = addBasic(db, id, [question, "answer"]);
    const study = studyScheduler(db);
    study.schedulerDeck({ deckId: id });
    const turn = study.schedulerQueue({ deckId: id });
    assert(turn);
    study.schedulerGrade({ deckId: id, cardId, turn: turn.turn, rating: 4, elapsedMs: 1300 });
    return id;
  };
  const first = make(a.db, "Vocabulary", "Mac");
  // Distinct offline deck IDs, with names that collide under Anki's collation.
  await new Promise((resolve) => setTimeout(resolve, 10));
  const second = make(b.db, "vocabulary", "Phone");
  const packets = [...a.pending().packets, ...b.pending().packets];
  for (const peer of [a, b]) {
    packets.forEach((packet, i) => peer.apply(i + 1, { ...packet, verdict: "accepted" }));
    assert.deepEqual(peer.status(), { cursor: packets.length, pending: 0, conflicts: 0 });
    assert.equal(progress(peer.db, first).path, "Vocabulary");
    assert.equal(progress(peer.db, second).path, "vocabulary (" + second + ")");
    assert.deepEqual(
      peer.db.query(
        "SELECT c.did,n.flds,c.reps FROM cards c JOIN notes n ON c.nid=n.id WHERE c.did!=1 ORDER BY c.did",
      ),
      [
        [first, "Mac\x1fanswer", 1],
        [second, "Phone\x1fanswer", 1],
      ],
    );
    assert.equal(progress(peer.db, first).reviewed, 2);
  }
});
