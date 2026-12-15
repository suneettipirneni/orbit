import assert from "node:assert/strict";
import { dirname } from "node:path";
import test, { type TestContext } from "node:test";
import { deckFixture, step, checkReplicas } from "./deck-fixture.ts";
import { importDeck, imported } from "./import-fixture.ts";

async function lostImport(t: TestContext, count: number) {
  const group = await deckFixture(t);
  const { a, b, c, remove } = group;
  remove(a);
  importDeck(b.db, dirname(b.db.databasePath), count, 4, "Offline destinations");
  assert.equal(b.status().pending, 1);
  await step(a);
  await checkReplicas([a, b, c], 1);
  assert.equal(imported(c.db), 0);
  return group;
}

test("recover a fragmented import with one decision after restart", async (t) => {
  const { a, b, c, reopen, id } = await lostImport(t, 512);
  const [entry] = b.inspect(null).entries;
  assert.equal(entry.kind, "import");
  assert.equal(entry.restoreDeck, "Default");
  assert.equal(entry.batch?.notes, 512);
  assert.equal(entry.batch?.cards, 512);
  assert.equal(entry.batch?.sample.length, 3);
  assert(JSON.stringify(entry).length < 1024);
  assert(entry.canRestore);
  assert.deepEqual(c.inspect(null).entries, [entry]);
  b.resolve({ ...entry, choice: "restore" });
  assert.equal(imported(b.db), 512);
  assert.equal(b.status().pending, 1);
  const snapshot = b.db.query("SELECT id,guid,flds FROM notes ORDER BY id");
  // Upload one piece. The other two copies must still offer a comparison.
  assert.equal((await step(b)).pending, 1);
  for (const peer of [a, c]) {
    await step(peer);
    assert.equal(imported(peer.db), 0);
    assert.deepEqual(peer.inspect(null).entries, [entry]);
  }
  b.db.close();
  const restarted = reopen();
  await checkReplicas([restarted, a, c], 0);
  assert.equal(imported(c.db), 512);
  assert.deepEqual(c.db.query("SELECT id,guid,flds FROM notes ORDER BY id"), snapshot);
  assert.deepEqual(c.db.query("SELECT count(*) FROM cards WHERE did=1 AND reps=0"), [[515]]);
  assert.deepEqual(c.db.query("SELECT id FROM decks WHERE id=?", [id]), []);
  assert.deepEqual(c.db.query("SELECT choice FROM orbit_resolutions"), [["restore"]]);
});

test("a GUID collision outside the sample invalidates the entire recovery", async (t) => {
  const { a, b, c } = await lostImport(t, 45);
  const [entry] = b.inspect(null).entries;
  assert(entry.canRestore);
  const conflict = b.db.invoke<{ entries: { changes: { table: string; after: unknown[] }[] }[] }>(
    "OrbitSync",
    { action: "conflicts" },
  );
  const last = conflict.entries[0].changes.filter((c) => c.table === "notes").at(-1)!;
  assert(!entry.batch?.sample.includes(String(last.after[7])));
  b.db.query("UPDATE notes SET guid=? WHERE id=(SELECT min(id) FROM notes)", [
    String(last.after[1]),
  ]);
  // SQL now emits a packet for this identity edit. Confirm that all
  // devices see the collision before trying the stale restore.
  assert.equal(b.status().pending, 1);
  await checkReplicas([b, a, c], 1);
  assert.equal(c.inspect(null).entries[0].canRestore, false);
  const [updated] = b.inspect(null).entries;
  assert.equal(updated.canRestore, false);
  assert.throws(() => b.resolve({ ...entry, choice: "restore" }));
  assert.throws(() => b.resolve({ ...updated, choice: "restore" }));
  assert.equal(imported(b.db), 0);
  assert.equal(b.status().pending, 0);
  assert.equal(b.status().conflicts, 1);
});

test("a failure after some inserts rolls back every row and leaves the comparison retryable", async (t) => {
  const { b } = await lostImport(t, 32);
  const [entry] = b.inspect(null).entries;
  b.db.query(
    "CREATE TEMP TRIGGER stop_restore BEFORE INSERT ON notes WHEN (SELECT count(*) FROM notes)>15 BEGIN SELECT RAISE(ABORT,'full disk'); END",
  );
  assert.throws(() => b.resolve({ ...entry, choice: "restore" }));
  assert.equal(imported(b.db), 0);
  assert.deepEqual(b.db.query("SELECT count(*) FROM cards"), [[3]]);
  assert.deepEqual(b.db.query("SELECT count(*) FROM orbit_resolutions"), [[0]]);
  assert.equal(b.status().pending, 0);
  assert.deepEqual(b.inspect(null).entries, [entry]);
  b.db.query("DROP TRIGGER stop_restore");
  b.resolve({ ...entry, choice: "restore" });
  assert.equal(imported(b.db), 32);
});

test("a competing keep decision rolls back a provisional import on its author", async (t) => {
  const { a, b, c } = await lostImport(t, 128);
  const [entry] = a.inspect(null).entries;
  a.resolve({ ...entry, choice: "keep" });
  b.resolve({ ...entry, choice: "restore" });
  assert.equal(imported(b.db), 128);
  await step(a);
  await checkReplicas([b, c, a], 0);
  for (const peer of [a, b, c]) {
    assert.equal(imported(peer.db), 0);
    assert.deepEqual(peer.db.query("SELECT choice FROM orbit_resolutions"), [["keep"]]);
    assert.deepEqual(peer.db.query("SELECT count(*) FROM cards"), [[3]]);
    assert.deepEqual(peer.db.query("SELECT count(*) FROM orbit_shadow"), [[0]]);
  }
});

test("a new copy of the same GUID reaching the server first prevents a duplicate offline restoration", async (t) => {
  const { a, b, c } = await lostImport(t, 8);
  const [entry] = b.inspect(null).entries;
  const retained = b.db.invoke<{ entries: { changes: { table: string; after: unknown[] }[] }[] }>(
    "OrbitSync",
    { action: "conflicts" },
  );
  const last = retained.entries[0].changes.filter((row) => row.table === "notes").at(-1)!;
  const guid = String(last.after[1]);
  const note = a.db.invoke<{ fields: string[]; guid: string }>("NewNote", {
    ntid: String(last.after[2]),
  });
  note.guid = guid;
  note.fields = ["New copy of retained note", "Edited on a different device"];
  a.db.invoke("AddNote", { note, deckId: 1 });
  const [[otherID]] = a.db.query("SELECT id FROM notes WHERE guid=?", [guid]);
  assert.notEqual(otherID, last.after[0]);
  b.resolve({ ...entry, choice: "restore" });
  await step(a);
  const { changes } = await b.exchange(AbortSignal.timeout(5000));
  assert.deepEqual(
    changes.map((row) => row.verdict),
    ["accepted", "conflict"],
  );
  await checkReplicas([a, b, c], 1);
  for (const peer of [a, b, c]) {
    assert.equal(imported(peer.db), 0);
    assert.equal(peer.inspect(null).entries[0].canRestore, false);
    assert.deepEqual(peer.db.query("SELECT id FROM notes WHERE guid=?", [guid]), [[otherID]]);
  }

  // Releasing the identity advances its version. A fresh decision based
  // on that deletion can then reuse it with the original note ID.
  a.db.invoke("RemoveNotes", { noteIds: [otherID] });
  const deletion = a.pending().packets[0];
  await checkReplicas([a, b, c], 1);
  const [retry] = c.inspect(null).entries;
  assert(retry.canRestore);
  c.resolve({ ...retry, choice: "restore" });
  assert(c.pending().packets[0].body.includes(deletion.id));
  await checkReplicas([c, b, a], 0);
  assert.equal(imported(b.db), 8);
  assert.deepEqual(b.db.query("SELECT id FROM notes WHERE guid=?", [guid]), [[last.after[0]]]);
});
