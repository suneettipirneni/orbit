import assert from "node:assert/strict";
import test from "node:test";
import { libraryCommands } from "../../../packages/collection/src/native/library.ts";
import { checkReplicas, signal, step } from "./deck-fixture.ts";
import { assertSameRows, snapshot } from "./writers/snapshot.ts";

import { assertLinked, sharedPreset } from "./preset-fixture.ts";

for (const first of ["assignment", "removal"]) {
  test(`preset ${first} wins, with a restart before the second decision`, async (t) => {
    const { a, b, c, id, custom, assign, remove, reopen } = await sharedPreset(t);
    if (first === "assignment") {
      assign(a, id);
      remove(b);
    } else {
      remove(a);
      assign(b, id);
    }
    const expected = snapshot(a.db);
    await step(a);
    const { changes } = await b.exchange(signal());
    assert.deepEqual(
      changes.map((row) => row.verdict),
      ["accepted", "conflict"],
    );
    const [winner, late] = changes;
    b.apply(winner.cursor, winner);
    b.db.close();
    const phone = reopen();
    assert.equal(assertLinked(phone, id), custom);
    assertLinked(phone, 1);
    assert.throws(() => phone.apply(late.cursor, { ...late, verdict: "accepted" }));
    await checkReplicas([phone, a, c], 1);
    for (const peer of [phone, a, c]) {
      assertSameRows(expected, snapshot(peer.db));
      assert.equal(assertLinked(peer, id), first === "assignment" ? custom : 1);
      assert.deepEqual(peer.db.query("SELECT kind,k FROM orbit_shadow"), []);
    }
  });
}

test("different decks can adopt a preset independently, then delete it after seeing both assignments", async (t) => {
  const { a, b, c, id, custom, assign, remove } = await sharedPreset(t);
  const other = libraryCommands(a.db, "Study").createDeck({ name: "Another" }).id;
  await checkReplicas([a, b, c], 0);
  assign(a, id);
  assign(b, other);
  await checkReplicas([a, b, c], 0);
  for (const deck of [id, other]) assert.equal(assertLinked(c, deck), custom);
  remove(c);
  await checkReplicas([c, a, b], 0);
  for (const peer of [a, b, c])
    for (const deck of [1, id, other]) assert.equal(assertLinked(peer, deck), 1);
});

test("undoing a preset removal cannot authorize an offline assignment from before the removal", async (t) => {
  const { a, b, c, id, custom, assign, remove } = await sharedPreset(t);
  assign(b, id);
  remove(a);
  a.db.invoke("Undo");
  assert.equal(assertLinked(a, 1), custom);
  await step(a);
  const page = await b.exchange(signal());
  // The numeric ID and preset settings are identical after undo, but
  // the assignment was made against the previous lifetime of that ID.
  assert.deepEqual(
    page.changes.map((row) => row.verdict),
    ["accepted", "accepted", "conflict"],
  );
  await checkReplicas([b, a, c], 1);
  for (const peer of [a, b, c]) {
    assert.equal(assertLinked(peer, 1), custom);
    assert.equal(assertLinked(peer, id), 1);
  }
});
