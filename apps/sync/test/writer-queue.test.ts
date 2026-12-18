import assert from "node:assert/strict";
import test from "node:test";
import { join } from "node:path";
import { openCollection } from "../../../packages/anki-core/src/index.ts";
import { devices } from "./three-devices.ts";
import { checkReplicas, step } from "./deck-fixture.ts";
import { answer, fixture } from "./fixture.ts";
import { snapshot } from "./writers/snapshot.ts";
import { auditPair } from "./writers/audit.ts";
import { filteredCommands } from "../../../packages/collection/src/native/decks/filtered.ts";
import { config, setConfig } from "../../../packages/collection/src/native/config.ts";

test("building, emptying and rebuilding a filtered deck restores card membership", async (t) => {
  const { db, audit, auditRetry } = await auditPair(fixture(t));
  const filters = filteredCommands(db);
  let deckId = 0;
  await audit(() => {
    deckId = filters.buildFilter({
      ...filters.filteredOptions({ deckId: 0 }).draft,
      name: "Planets",
      reschedule: true,
      terms: [{ search: "deck:Default", limit: 2, order: 0 }],
    }).id;
  });
  assert.equal(db.query("SELECT id FROM cards WHERE did=?", [deckId]).length, 2);
  await auditRetry(() => filters.manageFilter({ deckId, action: "empty" }));
  await auditRetry(() => filters.manageFilter({ deckId, action: "rebuild" }));
  assert.equal(db.query("SELECT id FROM cards WHERE did=?", [deckId]).length, 2);
});

test("a filtered deck draft cannot overwrite a peer rebuild after reconnect", async (t) => {
  const { db, owner, peer, audit, auditRetry } = await auditPair(fixture(t));
  const filters = filteredCommands(db);
  const other = filteredCommands(peer.db);
  let deckId = 0;
  await audit(() => {
    deckId = filters.buildFilter({
      ...filters.filteredOptions({ deckId: 0 }).draft,
      name: "Planets",
      terms: [{ search: "deck:Default", limit: 2, order: 0 }],
    }).id;
  });

  // Reading the editor uses both JSON and raw protobuf. A method named
  // GetOrCreate could plausibly write defaults. Check the rows and the
  // queue before using the returned revision as a concurrency guard.
  const before = snapshot(db);
  const stale = filters.filteredOptions({ deckId }).draft;
  assert(stale.revision);
  assert.deepEqual(snapshot(db), before);
  assert.equal(owner.status().pending, 0);

  const remote = other.filteredOptions({ deckId }).draft;
  other.buildFilter({ ...remote, terms: [{ ...remote.terms[0], limit: 1 }] });
  await checkReplicas([peer, owner], 0);
  const rebuilt = snapshot(db);
  assert.equal(db.query("SELECT id FROM cards WHERE did=?", [deckId]).length, 1);
  assert.throws(() => filters.buildFilter({ ...stale, name: "Old draft" }), /filter changed/);
  assert.deepEqual(snapshot(db), rebuilt);
  assert.equal(owner.status().pending, 0);

  // Reopening loads the peer's revision. A local failure after the deck
  // write must still permit retrying that same draft with no card loss.
  const fresh = filters.filteredOptions({ deckId }).draft;
  assert.equal(fresh.terms[0].limit, 1);
  await auditRetry(() => filters.buildFilter({ ...fresh, name: "New draft" }));
  assert.equal(other.filteredOptions({ deckId }).draft.name, "New draft");
});

test("a new day restores buried cards without waiting for the next edit", async (t) => {
  const { db, audit } = await auditPair(fixture(t));
  const [[id]] = db.query("SELECT min(id) FROM cards");
  await audit(() => db.invoke("BuryOrSuspendCards", { cardIds: [id], mode: "BURY_USER" }));
  // A last-unburied clock over a week ahead forces Anki's rollover
  // path without changing the wall clock or waiting for midnight.
  setConfig(db, "lastUnburied", 999999);
  await audit(() => db.invoke("SchedTimingToday"));
  assert.deepEqual(db.query("SELECT queue FROM cards WHERE id=?", [id]), [[0]]);
});

test("independent day changes leave the next grade valid even after a restart", async (t) => {
  const { a, b, c, ids, at, reopen } = await devices(t);
  const [card, other] = ids;
  a.db.invoke("BuryOrSuspendCards", { cardIds: [card, other], mode: "BURY_SCHED" });
  await checkReplicas([a, b, c], 0);

  // All three clocks advance in isolation. Only the phone grades.
  // The Mac publishes first, the tablet after the grade has won.
  for (const peer of [a, b, c]) {
    setConfig(peer.db, "lastUnburied", 999999);
    peer.db.invoke("SchedTimingToday");
    assert.equal(peer.status().pending, 2);
  }
  a.db.invoke("SetFlag", { cardIds: [card], flag: 2 });
  answer(b.db, card, "GOOD", at, 1000);
  b.db.close();
  const phone = reopen();
  await step(a);
  await step(phone);
  const { changes } = await c.exchange(AbortSignal.timeout(5000));
  assert.deepEqual(
    changes
      .slice(-2)
      .map((entry) => entry.verdict)
      .sort(),
    ["accepted", "conflict"],
  );
  await checkReplicas([c, a, phone], 0);
  assert.deepEqual(a.db.query("SELECT cid,ease FROM revlog"), [[card, 3]]);
  assert.deepEqual(a.db.query("SELECT flags,reps FROM cards WHERE id=?", [card]), [[2, 1]]);
  assert.deepEqual(a.db.query("SELECT queue FROM cards WHERE id=?", [other]), [[0]]);
  assert.deepEqual(c.db.query("SELECT * FROM orbit_shadow"), []);
});

for (const first of ["timer", "suspension"]) {
  test(
    "explicit suspension wins over a simultaneous day change with " + first + " first",
    async (t) => {
      const { db, owner, peer, audit } = await auditPair(fixture(t));
      const [[id]] = db.query("SELECT min(id) FROM cards");
      await audit(() => db.invoke("BuryOrSuspendCards", { cardIds: [id], mode: "BURY_USER" }));
      setConfig(db, "lastUnburied", 999999);
      db.invoke("SchedTimingToday");
      peer.db.invoke("BuryOrSuspendCards", { cardIds: [id], mode: "SUSPEND" });
      await checkReplicas(first === "timer" ? [owner, peer] : [peer, owner], 0);
      assert.deepEqual(db.query("SELECT queue FROM cards WHERE id=?", [id]), [[-1]]);
    },
  );
}

test("a failed second restore rolls back both cards and the private day stamp", async (t) => {
  const { db, owner, audit } = await auditPair(fixture(t));
  const ids = db.query("SELECT id FROM cards ORDER BY id LIMIT 2").map(([id]) => id);
  await audit(() => db.invoke("BuryOrSuspendCards", { cardIds: ids, mode: "BURY_USER" }));
  setConfig(db, "lastUnburied", 999999);
  db.query(
    "CREATE TEMP TRIGGER reject_second BEFORE INSERT ON orbit_outbox WHEN EXISTS(SELECT 1 FROM orbit_outbox) BEGIN SELECT RAISE(ABORT,'disk full'); END",
  );
  const wake = () => db.invoke("SchedTimingToday");
  assert.throws(wake, /disk full/);
  db.query("DROP TRIGGER reject_second");
  assert.equal(owner.status().pending, 0);
  assert.equal(config(db, "lastUnburied", 0), 999999);
  assert.deepEqual(db.query("SELECT count(*) FROM cards WHERE queue=-3"), [[2]]);
  await audit(wake);
  assert.notEqual(config(db, "lastUnburied", 0), 999999);
  wake();
  assert.equal(owner.status().pending, 0);
});

test("new, review and learning cards return to the scheduler's original queues", async (t) => {
  const { a, b, ids } = await devices(t, 5);
  // Learning steps within the day use a timestamp, longer ones a day
  // number. Both can occur in the same collection. Anki decides which
  // queue to restore, then each receiver checks that choice independently.
  const cases = [
    { type: 0, due: 1, queue: 0 },
    { type: 2, due: 10, queue: 2 },
    { type: 1, due: 1_700_000_000, queue: 1 },
    { type: 1, due: 12, queue: 3 },
    { type: 3, due: 1_700_000_001, queue: 1 },
    { type: 3, due: 13, queue: 3 },
  ];
  const cards = ids.slice(0, cases.length);
  assert.equal(cards.length, cases.length);
  for (const [index, { type, due, queue }] of cases.entries()) {
    a.db.query("UPDATE cards SET type=?,due=?,queue=? WHERE id=?", [
      type,
      due,
      queue,
      cards[index],
    ]);
  }
  await checkReplicas([a, b], 0);
  // No contact with the relay between bury and restore. Each claim
  // must refer to the pending bury before it has a server receipt.
  a.db.invoke("BuryOrSuspendCards", { cardIds: cards, mode: "BURY_USER" });
  setConfig(a.db, "lastUnburied", 999999);
  a.db.invoke("SchedTimingToday");
  assert.equal(a.status().pending, 1 + cases.length);
  await checkReplicas([a, b], 0);
  assert.deepEqual(
    b.db.query("SELECT queue FROM cards ORDER BY id LIMIT ?", [cases.length]),
    cases.map(({ queue }) => [queue]),
  );
});

test("reading the default day boundary cannot leave a change for the next unrelated write", async (t) => {
  const { db, owner, peer, audit } = await auditPair(fixture(t));
  const clock = "SELECT CAST(val AS TEXT) FROM config WHERE key='rollover'";
  assert.deepEqual(db.query(clock), []);
  db.invoke("GetDeckConfigsForUpdate", { did: 1 });
  db.invoke("SchedTimingToday");
  assert.deepEqual(db.query("SELECT kind,k FROM orbit_touched"), []);
  assert.deepEqual(db.query(clock), []);
  assert.equal(owner.status().pending, 0);
  await audit(() => setConfig(db, "rollover", 7));
  assert.deepEqual(peer.db.query(clock), [["7"]]);
  await audit(() => setConfig(db, "rollover", 4));
  assert.equal(config(peer.db, "rollover", 0), 4);
});

test("an independent Anki profile still fills a missing day boundary on first use", (t) => {
  const { mac } = fixture(t);
  using db = openCollection(join(mac, "..", "unpaired", "collection.anki2"), { create: true });
  assert.deepEqual(db.query("SELECT key FROM config WHERE key='rollover'"), []);
  db.invoke("SchedTimingToday");
  assert.equal(config(db, "rollover", 0), 4);
});
