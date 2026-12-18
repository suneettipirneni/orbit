import assert from "node:assert/strict";
import test from "node:test";
import { studyScheduler } from "../../../packages/anki-renderer/src/node/study/index.ts";
import { answer } from "./fixture.ts";
import { devices } from "./three-devices.ts";
import { libraryCommands } from "../../../packages/collection/src/native/library.ts";

const signal = () => AbortSignal.timeout(5000);

test("a fast peer clock cannot hide the next local rating or its undo receipt", async (t) => {
  const { a, b, ids } = await devices(t);
  const future = Date.now() + 86400000;
  answer(a.db, ids[0], "EASY", future, 1200);
  for (const peer of [a, b]) await peer.step(false, signal());

  const study = studyScheduler(b.db);
  const deckId = 1;
  study.schedulerDeck({ deckId });
  const card = study.schedulerQueue({ deckId })!;
  assert.notEqual(card.cardId, ids[0]);
  const entry = study.schedulerGrade({
    deckId,
    cardId: card.cardId,
    turn: card.turn,
    rating: 4,
    elapsedMs: 930,
  });
  assert.equal(libraryCommands(b.db, "Study").library().reviewed, 1);
  assert(entry);
  assert(entry.id < future);
  assert.equal(study.schedulerLog({ entries: [entry] }).canUndo, true);
  study.schedulerUndo({ entry });
  for (const peer of [b, a]) {
    await peer.step(false, signal());
    assert.deepEqual(peer.db.query("SELECT id,cid FROM revlog"), [[future, ids[0]]]);
    assert.equal(peer.status().conflicts, 0);
  }
});

test("a local timestamp collision stays on today's schedule despite a future review", async (t) => {
  const { a, b, ids, at } = await devices(t);
  answer(a.db, ids[0], "EASY", at, 1100);
  answer(a.db, ids[1], "EASY", at + 86400000, 1200);
  for (const peer of [a, b]) await peer.step(false, signal());

  const study = studyScheduler(b.db);
  const deckId = 1;
  study.schedulerDeck({ deckId });
  const card = study.schedulerQueue({ deckId })!;
  const clock = t.mock.method(Date, "now", () => at);
  const entry = study.schedulerGrade({
    deckId,
    cardId: card.cardId,
    turn: card.turn,
    rating: 4,
    elapsedMs: 940,
  });
  clock.mock.restore();
  assert.equal(entry?.id, at + 1);
  for (const peer of [b, a]) {
    await peer.step(false, signal());
    assert.equal(libraryCommands(peer.db, "Study").library().reviewed, 2);
    assert.equal(peer.status().conflicts, 0);
  }
});

test("three simultaneous offline answers on different cards all count in server order", async (t) => {
  const { a, b, c, ids, at } = await devices(t);
  const peers = [a, b, c];
  for (const [i, peer] of peers.entries()) {
    answer(peer.db, ids[i], "EASY", at, 1000 + i);
    assert.deepEqual(peer.db.query("SELECT id FROM revlog"), [[at]]);
  }
  for (const peer of [b, c, a, b, c]) await peer.step(false, signal());
  for (const peer of peers) {
    assert.deepEqual(peer.status(), { cursor: 3, pending: 0, conflicts: 0 });
    assert.deepEqual(
      peer.db.query("SELECT id,cid,time FROM revlog ORDER BY id"),
      [1, 2, 0].map((i, n) => [at + n, ids[i], 1000 + i]),
    );
    assert.equal(libraryCommands(peer.db, "Study").library().reviewed, 3);
    assert.deepEqual(peer.db.query("SELECT reps FROM cards"), [[1], [1], [1]]);
  }
});

test("a displaced offline grade and its undo never remove the other card, even after restart", async (t) => {
  const { a, b, c, ids, at, reopen } = await devices(t);
  answer(a.db, ids[0], "EASY", at, 1100);
  answer(b.db, ids[1], "GOOD", at, 1200);
  b.db.invoke("Undo");
  await a.step(false, signal());
  const { changes } = await b.exchange(signal());
  assert.deepEqual(
    changes.map((row) => row.verdict),
    ["accepted", "accepted", "accepted"],
  );
  for (const row of changes.slice(0, 2)) b.apply(row.cursor, row);
  assert.deepEqual(b.db.query("SELECT cid FROM revlog WHERE cid=?", [ids[1]]), []);
  b.db.close();
  const restarted = reopen();
  for (const peer of [restarted, c, a]) {
    await peer.step(false, signal());
    assert.deepEqual(peer.status(), { cursor: 3, pending: 0, conflicts: 0 });
    assert.deepEqual(peer.db.query("SELECT id,cid FROM revlog"), [[at, ids[0]]]);
    assert.deepEqual(peer.db.query("SELECT reps FROM cards ORDER BY id"), [[1], [0], [0]]);
    assert.deepEqual(peer.db.query("SELECT * FROM orbit_shadow"), []);
  }
});

test("a provisional neighboring timestamp cannot change another device's chosen slot", async (t) => {
  const { a, b, c, ids, at } = await devices(t);
  answer(a.db, ids[0], "EASY", at, 1100);
  answer(b.db, ids[1], "GOOD", at, 1200);
  answer(c.db, ids[2], "GOOD", at + 1, 1300);
  for (const peer of [a, b, c, a, b]) await peer.step(false, signal());
  for (const peer of [a, b, c]) {
    assert.equal(peer.status().conflicts, 0);
    assert.deepEqual(
      peer.db.query("SELECT id,cid FROM revlog ORDER BY id"),
      ids.map((id, i) => [at + i, id]),
    );
    assert.deepEqual(peer.db.query("SELECT * FROM orbit_shadow"), []);
  }
});

test("only one answer to the same turn counts and its alternative restores beside a displaced review", async (t) => {
  const { a, b, c, ids, at } = await devices(t);
  const progress = { action: "reviewDays", boundaries: [at, at + 2] };
  answer(a.db, ids[0], "EASY", at, 1100);
  answer(b.db, ids[1], "EASY", at, 1200);
  answer(c.db, ids[1], "GOOD", at, 1300);
  assert.deepEqual(c.db.invoke("OrbitSync", progress), [
    { ratings: [0, 0, 1, 0], milliseconds: 1300 },
  ]);
  for (const peer of [a, b, c, a, b]) await peer.step(false, signal());
  for (const peer of [a, b, c]) {
    assert.equal(peer.status().conflicts, 1);
    assert.deepEqual(peer.db.query("SELECT cid,ease FROM revlog ORDER BY id"), [
      [ids[0], 4],
      [ids[1], 4],
    ]);
    assert.deepEqual(peer.db.invoke("OrbitSync", progress), [
      { ratings: [0, 0, 0, 2], milliseconds: 2300 },
    ]);
    assert.deepEqual(peer.inspect(null), a.inspect(null));
  }
  const [item] = c.inspect(null).entries;
  assert.equal(item.canRestore, true);
  c.resolve({ ...item, choice: "restore" });
  for (const peer of [c, b, a]) {
    await peer.step(false, signal());
    assert.deepEqual(peer.status(), { cursor: 4, pending: 0, conflicts: 0 });
    assert.deepEqual(peer.db.query("SELECT id,cid,ease,time FROM revlog ORDER BY id"), [
      [at, ids[0], 4, 1100],
      [at + 1, ids[1], 3, 1300],
    ]);
    assert.deepEqual(peer.db.invoke("OrbitSync", progress), [
      { ratings: [0, 0, 1, 1], milliseconds: 2400 },
    ]);
  }
});

test("Undo and Redo follow the relocated review without editing another card", async (t) => {
  const { a, b, c, ids, at } = await devices(t);
  answer(a.db, ids[0], "EASY", at, 1100);
  answer(b.db, ids[1], "GOOD", at, 1200);
  const steps = () => b.db.invoke<{ steps: number[] }>("OrbitReviewSteps").steps;
  const original = steps();
  assert.equal(original.length, 1);
  for (const peer of [a, b, c, a]) await peer.step(false, signal());
  assert.deepEqual(steps(), original);
  for (const action of ["Undo", "Redo"]) {
    b.db.invoke(action);
    for (const peer of [b, a, c]) {
      await peer.step(false, signal());
      assert.equal(peer.status().conflicts, 0);
      const rows = peer.db.query("SELECT id,cid FROM revlog ORDER BY id");
      const count = action === "Undo" ? 1 : 2;
      assert.deepEqual(
        rows,
        ids.slice(0, count).map((id, i) => [at + i, id]),
      );
      assert.equal(libraryCommands(peer.db, "Study").library().reviewed, count);
    }
  }
});

test("overlapping offline histories converge across upload boundaries and a lost response", async (t) => {
  const width = 70;
  const { a, b, c, ids, at, reopen } = await devices(t, width * 3);
  // Every author occupies the same dense range of local timestamps.
  // IDs increase within one upload, then replay starts at the same time
  // again on the next device. No two authors answer the same card.
  const peers = [a, b, c];
  const expected: number[][] = [];
  for (const [author, peer] of peers.entries()) {
    for (let i = 0; i < width; i++) {
      const cid = ids[author * width + i];
      answer(peer.db, cid, "EASY", at + i, 1000 + author);
      expected.push([at + expected.length, cid, 1000 + author]);
    }
    assert.equal(peer.status().pending, width);
  }
  for (const [index, peer] of peers.entries()) {
    if (index === 1) {
      // The server stored the first page but the owner never saw it.
      await peer.exchange(signal());
      peer.db.close();
      peers[index] = reopen();
    }
    for (let n = 0; n < 6 && peers[index].status().pending; n++)
      await peers[index].step(false, signal());
    assert.equal(peers[index].status().pending, 0);
  }
  for (const peer of peers) {
    for (let n = 0; n < 6 && peer.status().cursor < expected.length; n++)
      await peer.step(false, signal());
    assert.deepEqual(peer.status(), { cursor: expected.length, pending: 0, conflicts: 0 });
    assert.deepEqual(peer.db.query("SELECT id,cid,time FROM revlog ORDER BY id"), expected);
    assert.deepEqual(peer.db.query("SELECT * FROM orbit_shadow"), []);
    for (const table of ["decks", "cards", "orbit_versions", "orbit_review_slots"]) {
      const sql = "SELECT * FROM " + table + " ORDER BY 1";
      assert.deepEqual(peer.db.query(sql), a.db.query(sql), table);
    }
  }
});

test("late and clock-skewed offline answers keep history but only today's work counts today", async (t) => {
  const { a, b, c, ids } = await devices(t);
  const end = libraryCommands(a.db, "Study").library().nextDayAt * 1000;
  // Subtract a calendar day so the actual scheduler boundary is tested
  // even on a day that contains a daylight saving transition.
  const start = new Date(end);
  start.setDate(start.getDate() - 1);
  const times = [start.getTime() - 1, start.getTime(), end];
  const peers = [a, b, c];
  for (const [i, peer] of peers.entries()) {
    answer(peer.db, ids[i], "EASY", times[i], [12000, 42000, 25000][i]);
  }
  // Simulate the device with a fast clock arriving first.
  for (const peer of [c, b, a, c, b]) await peer.step(false, signal());
  for (const peer of peers) {
    assert.deepEqual(peer.status(), { cursor: 3, pending: 0, conflicts: 0 });
    assert.deepEqual(
      peer.db.query("SELECT id,cid FROM revlog ORDER BY id"),
      times.map((time, i) => [time, ids[i]]),
    );
    const library = libraryCommands(peer.db, "Study").library();
    assert.equal(library.reviewed, 1);
    assert.equal(library.reviewMinutes, 1);
    const hour = 3600000;
    assert.deepEqual(
      peer.db.invoke("OrbitSync", {
        action: "reviewDays",
        boundaries: [+start - 24 * hour, +start - 23 * hour, +start, end, end + 25 * hour],
      }),
      [
        { ratings: [0, 0, 0, 0], milliseconds: 0 },
        { ratings: [0, 0, 0, 1], milliseconds: 12000 },
        { ratings: [0, 0, 0, 1], milliseconds: 42000 },
        { ratings: [0, 0, 0, 1], milliseconds: 25000 },
      ],
    );
    assert.deepEqual(peer.db.query("SELECT reps FROM cards"), [[1], [1], [1]]);
  }
});
