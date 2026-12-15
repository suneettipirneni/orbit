import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { scheduleCommands } from "../../../packages/collection/src/native/browser/schedule.ts";
import { libraryCommands } from "../../../packages/collection/src/native/library.ts";
import { studySeed } from "./backlog-fixture.ts";
import { checkReplicas, signal, step } from "./deck-fixture.ts";
import { answer, fixture } from "./fixture.ts";
import { auditPair } from "./writers/audit.ts";
import { assertSameRows, snapshot } from "./writers/snapshot.ts";

const easy = { action: "grade", rating: "Easy" } as const;

async function selection(t: TestContext) {
  const pair = await auditPair(fixture(t));
  const schedule = scheduleCommands(pair.db);
  const cardIds = pair.db
    .query("SELECT id FROM cards ORDER BY id LIMIT 2")
    .map(([id]) => Number(id));
  assert.equal(cardIds.length, 2);
  const open = () => schedule.scheduleScope({ cardIds }).ticket;
  return { ...pair, schedule, cardIds, open };
}

for (const change of [
  { action: "due", days: "7!" },
  { action: "reset", resetCounts: true, restorePosition: true },
  { action: "reposition", start: 1, step: 3, random: false, shift: true },
  easy,
] as const) {
  test(`browser ${change.action} syncs the entire selection once, then undoes it`, async (t) => {
    const { schedule, audit, auditRetry, open, db, owner, peer, cardIds } = await selection(t);
    if (change.action === "reset") {
      // A reset on brand-new cards can't show whether existing study
      // history survives. Start with real marks and review counts.
      const ticket = open();
      await audit(() => schedule.scheduleCards({ ticket, change: easy }));
    }
    const history = () => peer.db.query("SELECT * FROM revlog ORDER BY id");
    // Reposition may shift a card outside the selection. Check all
    // cards on undo, including any bystander moved out of the way.
    const schedules = () =>
      peer.db.query("SELECT id,type,queue,due,ivl,reps,lapses FROM cards ORDER BY id");
    const initial = schedules();
    const before = history();
    const ticket = open();
    const save = () => schedule.scheduleCards({ ticket, change });
    // A journal failure must leave the whole selection untouched and
    // the same ticket usable. After a successful retry, a repeated click
    // must return the original result without grading the cards again.
    await auditRetry(() => assert.deepEqual(save(), { count: cardIds.length, canUndo: true }));
    if (change.action === "grade") assert.equal(history().length, cardIds.length);
    const cursor = owner.status().cursor;
    save();
    assert.equal(owner.status().pending, 0);
    assert.equal(owner.status().cursor, cursor);
    assert.deepEqual(db.query("SELECT * FROM revlog ORDER BY id"), history());
    await audit(() => schedule.undoSchedule({ ticket }));
    assert.deepEqual(history(), before);
    assert.deepEqual(schedules(), initial);
  });
}

test("a grade arriving while Scheduling is open invalidates the selection before save", async (t) => {
  const { schedule, open, owner, peer, cardIds } = await selection(t);
  const ticket = open();
  answer(peer.db, cardIds[0], "GOOD", Date.now() - 10000, 750);
  await checkReplicas([peer, owner], 0);
  const expected = snapshot(peer.db);
  assert.throws(
    () => schedule.scheduleCards({ ticket, change: easy }),
    /selected schedules changed/,
  );
  assert.equal(owner.status().pending, 0);
  assertSameRows(expected, snapshot(owner.db));
});

for (const first of ["single", "batch"]) {
  test(`a two-card grade races a single review offline, ${first} first`, async (t) => {
    const { schedule, open, owner, peer, cardIds } = await selection(t);
    schedule.scheduleCards({ ticket: open(), change: easy });
    answer(peer.db, cardIds[0], "GOOD", Date.now() - 10000, 750);
    // Each device was correct for the version it saw. Once the server
    // orders the packets, a losing batch must leave neither a review
    // nor a changed due date behind on the second, uncontested card.
    const [winner, late] = first === "single" ? [peer, owner] : [owner, peer];
    const expected = snapshot(winner.db);
    await step(winner);
    const page = await late.exchange(signal());
    assert.deepEqual(
      page.changes.map((item) => item.verdict),
      ["accepted", "conflict"],
    );
    await checkReplicas([late, winner], 1);
    for (const replica of [owner, peer]) assertSameRows(expected, snapshot(replica.db));
  });
}

test("bulk grades stay in today's history after a fast peer clock, including undo", async (t) => {
  const group = fixture(t);
  studySeed(group.mac, group.phone, 24);
  const { db, owner, peer, audit } = await auditPair(group);
  const [first, ...cardIds] = db
    .query("SELECT id FROM cards ORDER BY id")
    .map(([id]) => Number(id));
  const future = Date.now() + 86400000;
  answer(peer.db, first, "GOOD", future, 800);
  await checkReplicas([peer, owner], 0);

  // One click grades several cards in the same millisecond. A collision
  // must not put the next answer after the latest row in the database,
  // which belongs to another device whose clock is a day ahead.
  const schedule = scheduleCommands(db);
  const { ticket } = schedule.scheduleScope({ cardIds });
  await audit(() => schedule.scheduleCards({ ticket, change: easy }));
  for (const copy of [db, peer.db]) {
    assert.deepEqual(copy.query("SELECT id,cid FROM revlog WHERE id>=?", [future]), [
      [future, first],
    ]);
    assert.equal(libraryCommands(copy, "Study").library().reviewed, cardIds.length);
  }
  await audit(() => schedule.undoSchedule({ ticket }));
  for (const copy of [db, peer.db]) {
    assert.deepEqual(copy.query("SELECT id,cid FROM revlog"), [[future, first]]);
    assert.equal(libraryCommands(copy, "Study").library().reviewed, 0);
  }
});
