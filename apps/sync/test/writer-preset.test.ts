import assert from "node:assert/strict";
import test from "node:test";
import type { CoreCollection } from "../../../packages/anki-core/src/index.ts";
import { presetCommands } from "../../../packages/collection/src/native/decks/presets.ts";
import { checkReplicas, signal, step } from "./deck-fixture.ts";
import { answer, fixture } from "./fixture.ts";
import { auditPair } from "./writers/audit.ts";
import { assertSameRows, snapshot } from "./writers/snapshot.ts";

function schedule(db: CoreCollection, reschedule = true) {
  const presets = presetCommands(db);
  const { ticket, assigned } = presets.deckPresets({ deckId: 1 });
  return () =>
    presets.saveDeckPreset({
      ticket,
      presetId: assigned,
      changes: {},
      fsrs: true,
      retentionPercent: 97,
      fsrsReschedule: reschedule,
    });
}

// Give two cards actual review histories. The third card is new and
// should retain its place regardless of the requested retention.
async function reviewed(group: ReturnType<typeof fixture>) {
  const pair = await auditPair(group);
  const [first, second] = pair.db
    .query("SELECT id FROM cards ORDER BY id")
    .map(([id]) => Number(id));
  const at = Date.now() - 10000;
  answer(pair.db, first, "EASY", at, 700);
  answer(pair.db, second, "EASY", at + 1000, 800);
  await checkReplicas([pair.owner, pair.peer], 0);
  return { ...pair, first, at: at + 2000 };
}

test("FSRS rescheduling, retry, undo and redo preserve the two real grades", async (t) => {
  const { db, audit, peer, owner } = await reviewed(fixture(t));
  const dates = () => peer.db.query("SELECT id,due,ivl FROM cards ORDER BY id");
  const history = () => peer.db.query("SELECT * FROM revlog WHERE ease>0 ORDER BY id");
  const before = dates();
  const grades = history();
  await audit(schedule(db, false));
  assert.deepEqual(dates(), before);
  await audit(() => db.invoke("Undo"));

  const save = schedule(db);
  const keys = await audit(save);
  const after = dates();
  assert.notDeepEqual(after[0], before[0]);
  assert.notDeepEqual(after[1], before[1]);
  assert.deepEqual(after[2], before[2]);
  assert.equal(keys.filter((key) => key.startsWith("revlog:")).length, 2);
  assert.deepEqual(history(), grades);
  save();
  assert.equal(owner.status().pending, 0);
  await audit(() => db.invoke("Undo"));
  assert.deepEqual(dates(), before);
  await audit(() => db.invoke("Redo"));
  assert.deepEqual(dates(), after);
  assert.deepEqual(history(), grades);
});

for (const firstWrite of ["grade", "reschedule"]) {
  test(`an offline grade races a two-card reschedule, ${firstWrite} first`, async (t) => {
    const { owner, peer, first, at } = await reviewed(fixture(t));
    schedule(owner.db)();
    answer(peer.db, first, "GOOD", at, 900);
    const [winner, late] = firstWrite === "grade" ? [peer, owner] : [owner, peer];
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

test("two offline edits to the same preset require a relay decision even without card changes", async (t) => {
  const { owner, peer } = await auditPair(fixture(t));
  for (const replica of [owner, peer]) {
    const api = presetCommands(replica.db);
    const { ticket, assigned } = api.deckPresets({ deckId: 1 });
    api.saveDeckPreset({
      ticket,
      presetId: assigned,
      changes: {},
      rename: replica === owner ? "Mac" : "Phone",
    });
  }
  const expected = snapshot(owner.db);
  await step(owner);
  const page = await peer.exchange(signal());
  assert.deepEqual(
    page.changes.map((item) => item.verdict),
    ["accepted", "conflict"],
  );
  await checkReplicas([peer, owner], 1);
  assertSameRows(expected, snapshot(peer.db));
});
