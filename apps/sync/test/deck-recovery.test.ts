import assert from "node:assert/strict";
import test from "node:test";
import { deckFixture, step, checkReplicas } from "./deck-fixture.ts";

test("a retained note can be restored offline without bringing back the removed deck", async (t) => {
  const { a, b, c, remove, add, id, reopen } = await deckFixture(t);
  remove(a);
  add(b);
  await checkReplicas([a, b, c], 1);
  const [entry] = b.inspect(null).entries;
  assert.equal(entry.kind, "note");
  assert.equal(entry.restoreDeck, "Default");
  assert(entry.canRestore);
  assert.equal(entry.fields[0].retained, "New offline question");
  assert.equal(entry.fields[1].retained, "New offline answer");
  // A competing decision must neither duplicate the card nor unwind the
  // other user's accepted restoration.
  b.resolve({ ...entry, choice: "restore" });
  c.resolve({ ...entry, choice: "keep" });
  const sql =
    "SELECT did FROM cards JOIN notes ON cards.nid=notes.id WHERE flds LIKE 'New offline question%'";
  assert.deepEqual(b.db.query(sql), [[1]]);
  b.db.close();
  const restarted = reopen();
  await step(restarted);
  await step(c);
  await checkReplicas([a, c, restarted], 0);
  assert.deepEqual(c.db.query(sql), [[1]]);
  assert.deepEqual(c.db.query("SELECT name FROM decks WHERE id=?", [id]), []);
  assert.deepEqual(c.db.query("SELECT choice FROM orbit_resolutions"), [["restore"]]);
});

test("recovery cannot overwrite a later card or restore into a changed comparison", async (t) => {
  const { a, b, c, remove, add, ids } = await deckFixture(t);
  remove(a);
  add(b);
  await checkReplicas([a, b, c], 1);
  const [entry] = b.inspect(null).entries;
  assert(entry.canRestore);
  // The destination name belongs to the user's comparison.
  b.db.invoke("RenameDeck", { deckId: 1, newName: "Inbox" });
  assert.throws(() => b.resolve({ ...entry, choice: "restore" }));
  assert.equal(b.status().conflicts, 1);
  const retained = b.db.invoke<{ entries: { changes: { table: string; key: number[] }[] }[] }>(
    "OrbitSync",
    { action: "conflicts" },
  ).entries[0];
  const [cardId] = retained.changes.find((row) => row.table === "cards")!.key;
  b.db.query("UPDATE cards SET id=? WHERE id=?", [cardId, ids[0]]);
  assert.equal(b.inspect(null).entries[0].canRestore, false);
  assert.throws(() => b.resolve({ ...entry, choice: "restore" }));
  assert.equal(b.db.query("SELECT id FROM cards").length, 3);
});
