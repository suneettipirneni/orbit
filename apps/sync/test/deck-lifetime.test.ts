import assert from "node:assert/strict";
import test from "node:test";
import { libraryCommands } from "../../../packages/collection/src/native/library.ts";
import { devices } from "./three-devices.ts";
import { deckFixture, step, signal, checkReplicas } from "./deck-fixture.ts";

for (const removeFirst of [false, true]) {
  test(
    "offline add and deck removal, first to reach the server is " +
      (removeFirst ? "removal" : "addition"),
    async (t) => {
      const { a, b, c, remove, add, id } = await deckFixture(t);
      remove(a);
      add(b);
      const [first, second] = removeFirst ? [a, b] : [b, a];
      await step(first);
      const { changes } = await second.exchange(signal());
      await checkReplicas([a, b, c], 1);
      assert.deepEqual(
        changes.map((row) => row.verdict),
        ["accepted", "conflict"],
      );
      assert.equal(c.db.query("SELECT id FROM decks WHERE id=?", [id]).length, removeFirst ? 0 : 1);
      assert.equal(
        c.db.query("SELECT id FROM cards WHERE did=?", [id]).length,
        removeFirst ? 0 : 1,
      );
    },
  );
}

test("independent moves commute but a later offline removal cannot hide an unseen move", async (t) => {
  const { a, b, c, move, remove, ids, id } = await deckFixture(t);
  move(b, ids[0]);
  move(a, ids[1]);
  remove(a);
  await step(b);
  const { changes } = await a.exchange(signal());
  assert.deepEqual(
    changes.map((row) => row.verdict),
    ["accepted", "accepted", "conflict"],
  );
  await checkReplicas([a, b, c], 1);
  assert.deepEqual(c.db.query("SELECT id FROM cards WHERE did=? ORDER BY id", [id]), [
    [ids[0]],
    [ids[1]],
  ]);
  // A new removal after observing both moves is safe.
  remove(c);
  await checkReplicas([c, a, b], 1);
  assert.deepEqual(c.db.query("SELECT id FROM cards"), [[ids[2]]]);
});

test("removing and recreating a deck rejects moves from the old generation", async (t) => {
  const { a, b, c, move, remove, ids, id } = await deckFixture(t);
  move(b, ids[0]);
  remove(a);
  a.db.invoke("Undo");
  move(a, ids[1]);
  await step(a);
  const { changes } = await b.exchange(signal());
  assert.deepEqual(
    changes.map((row) => row.verdict),
    ["accepted", "accepted", "accepted", "conflict"],
  );
  for (const row of changes.slice(0, -1)) b.apply(row.cursor, row);
  const stale = changes.at(-1)!;
  const before = b.status();
  assert.throws(() => b.apply(stale.cursor, { ...stale, verdict: "accepted" }));
  assert.deepEqual(b.status(), before);
  await checkReplicas([a, b, c], 1);
  assert.deepEqual(c.db.query("SELECT id FROM cards WHERE did=?", [id]), [[ids[1]]]);
});

test("queued moves and deletion keep their dependencies across reopen", async (t) => {
  const { a, b, c, move, remove, ids, reopen } = await deckFixture(t);
  move(b, ids[0]);
  move(b, ids[1]);
  b.db.close();
  const restored = reopen();
  remove(restored);
  await checkReplicas([restored, a, c], 0);
  assert.deepEqual(c.db.query("SELECT id FROM cards"), [[ids[2]]]);
});

test("a deck rename can race an incoming card without invalidating it", async (t) => {
  const { a, b, c, add, id } = await deckFixture(t);
  a.db.invoke("RenameDeck", { deckId: id, newName: "Renamed destination" });
  add(b);
  await step(a);
  await checkReplicas([b, c, a], 0);
  assert.deepEqual(c.db.query("SELECT name FROM decks WHERE id=?", [id]), [
    ["Renamed destination"],
  ]);
  assert.equal(c.db.query("SELECT id FROM cards WHERE did=?", [id]).length, 1);
});

for (const removeFirst of [true, false]) {
  test(
    "the deck remains usable across a restart between the winning " +
      (removeFirst ? "removal" : "addition") +
      " and the stale echo",
    async (t) => {
      const { a, b, c, id, remove, add, reopen } = await deckFixture(t);
      remove(removeFirst ? a : b);
      add(removeFirst ? b : a);
      await step(a);
      const {
        changes: [first, second],
      } = await b.exchange(signal());
      assert.equal(first.verdict, "accepted");
      assert.equal(second.verdict, "conflict");
      b.apply(first.cursor, first);
      b.db.close();
      const restarted = reopen();
      assert.equal(restarted.status().pending, 1);
      assert.deepEqual(
        restarted.db.query(
          "SELECT d.name FROM cards c LEFT JOIN decks d ON d.id=c.did WHERE c.did=?",
          [id],
        ),
        [["Offline destinations"]],
      );
      await checkReplicas([a, restarted, c], 1);
      assert.deepEqual(restarted.db.query("SELECT * FROM orbit_shadow"), []);
    },
  );
}

test("a clean creation receipt does not reshow a deck the author already removed", async (t) => {
  const { a, b, c } = await devices(t);
  const { id } = libraryCommands(a.db, "Offline").createDeck({ name: "Short lived" });
  a.db.invoke("RemoveDecks", { dids: [id] });
  const {
    changes: [creation],
  } = await a.exchange(signal());
  assert.equal(creation.verdict, "accepted");
  a.apply(creation.cursor, creation);
  assert.deepEqual(a.db.query("SELECT id FROM decks WHERE id=?", [id]), []);
  await checkReplicas([a, b, c], 0);
});

test("an unfinished upload cannot reserve a deck or publish part of a note", async (t) => {
  const { a, b, c, id, remove, add } = await deckFixture(t);
  const answer = "Long answer ".repeat(24000);
  add(b, answer);
  const first = await step(b);
  assert.equal(first.pending, 1);
  remove(a);
  const { changes } = await a.exchange(signal());
  assert.deepEqual(
    changes.map((row) => row.verdict),
    ["staged", "accepted"],
  );
  for (let i = 0; i < 8 && b.status().pending; i++) await step(b);
  await checkReplicas([a, b, c], 1);
  assert.deepEqual(c.db.query("SELECT id FROM decks WHERE id=?", [id]), []);
  assert.deepEqual(c.db.query("SELECT id FROM notes WHERE flds LIKE 'New offline question%'"), []);
  const [retained] = c.inspect(null).entries;
  assert.equal(retained.fields[1].retained, answer);
  assert(retained.canRestore);
});
