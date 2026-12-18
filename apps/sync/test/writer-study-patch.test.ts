import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { parsePatch, writePatch } from "../../../packages/contracts/src/index.ts";
import { studySetStore } from "../../../packages/collection/src/native/study-sets.ts";
import { checkReplicas, signal, step } from "./deck-fixture.ts";
import { answer, fixture } from "./fixture.ts";
import { assertSameRows, snapshot } from "./writers/snapshot.ts";
import { auditPair } from "./writers/audit.ts";

test("a mixed study patch reaches the next device and undoes as one action", async (t) => {
  const group = fixture(t);
  const { db, peer, audit } = await auditPair(group);
  const ids = db.query("SELECT id FROM cards ORDER BY id LIMIT 2").map(([id]) => Number(id));
  await audit(() => db.invoke("BuryOrSuspendCards", { cardIds: [ids[0]], mode: "SUSPEND" }));
  const collectionId = "test";
  const shelf = studySetStore(db, "Study", collectionId);
  group.cleanup.push(() => shelf.close());
  const api = shelf.routes;
  const patch = api.createStudyPatch({ collectionId, ids, exact: true });
  // An exact patch can put cards back in circulation. Flip both rows so
  // the importer must call two different scheduling commands. Checking
  // only the count would miss either half getting lost on the way over.
  const text = writePatch(
    parsePatch(patch.text).map((row) => ({ ...row, suspended: !row.suspended })),
    true,
  );
  api.queueStudyPatch({ collectionId, name: "Swap", text });
  const { token } = api.studyPatchPreview()!;
  const before = snapshot(db);
  const apply = () => api.decideStudyPatch({ action: "apply", token, ids });
  function assertUnchanged() {
    assert.deepEqual(snapshot(db), before);
    assert.deepEqual(db.query("SELECT 1 FROM orbit_outbox"), []);
    assert.deepEqual(db.query("SELECT 1 FROM orbit_touched"), []);
    assert.deepEqual(db.query("SELECT 1 FROM orbit_shadow"), []);
    assert.equal(api.studyPatchPreview()?.token, token);
  }
  // Both native callers validate their preview, but a stale or malformed
  // request must also be rejected at the shared write boundary.
  for (const input of [
    { suspend: [], restore: [] },
    { suspend: [ids[1]], restore: [ids[1]] },
    { suspend: [ids[0]], restore: [] },
    { suspend: [], restore: [ids[1]] },
    { suspend: [ids[1]], restore: [-1] },
  ])
    assert.throws(() => db.invoke("OrbitStudyPatch", input), /distinct cards|selection changed/);
  assertUnchanged();

  // Fail the restore after the first card has already changed. A second
  // compensating write would leave a window where a crash or an offline
  // device could preserve just the suspension.
  db.query(`CREATE TEMP TRIGGER fail_restore BEFORE UPDATE ON cards
    WHEN OLD.queue=-1 AND NEW.queue<>-1
    BEGIN SELECT RAISE(ABORT,'restore failed'); END`);
  assert.throws(apply, /restore failed/);
  db.query("DROP TRIGGER fail_restore");
  assertUnchanged();

  // Now let both card writes succeed but prevent the journal from
  // accepting them. Neither row can survive without a way to send it.
  db.query(`CREATE TEMP TRIGGER fail_capture BEFORE INSERT ON orbit_outbox
    BEGIN SELECT RAISE(ABORT,'journal failed'); END`);
  assert.throws(apply, /journal failed/);
  db.query("DROP TRIGGER fail_capture");
  assertUnchanged();

  const queues = () => peer.db.query("SELECT queue FROM cards ORDER BY id LIMIT 2");
  await audit(() => {
    assert.equal(apply(), 2);
    assert.deepEqual(db.query("SELECT count(*) FROM orbit_outbox"), [[1]]);
  });
  assert.deepEqual(queues(), [[0], [-1]]);
  await audit(() => db.invoke("Undo"));
  assert.deepEqual(queues(), [[-1], [0]]);
  await audit(() => db.invoke("Redo"));
  assert.deepEqual(queues(), [[0], [-1]]);
});

async function namedPatch(t: TestContext) {
  const group = fixture(t);
  const pair = await auditPair(group);
  const { db } = pair;
  const collectionId = "paired";
  const shelf = studySetStore(db, "Study", collectionId);
  group.cleanup.push(() => shelf.close());
  const api = shelf.routes;
  const ids = db.query("SELECT id FROM cards ORDER BY id LIMIT 2").map(([id]) => Number(id));
  const { text } = api.createStudyPatch({ collectionId, ids, exact: true });
  const cards = parsePatch(text);
  // The saved list includes the unchanged second card. Only the first
  // card was selected for scheduling, so these ID lists are different.
  cards[0] = { ...cards[0], suspended: true };
  api.queueStudyPatch({ collectionId, name: "Exam", text: writePatch(cards, true) });
  const { token } = api.studyPatchPreview()!;
  const apply = () =>
    api.decideStudyPatch({ action: "apply", token, ids: [ids[0]], keepAs: " Exam " });
  return { ...pair, api, token, apply, cardId: ids[0] };
}

test("keeping a named patch publishes membership and scheduling together", async (t) => {
  const { db, peer, audit, apply, api, token } = await namedPatch(t);
  const before = snapshot(db);
  for (const target of ["UPDATE ON cards", "INSERT ON orbit_set_cards", "INSERT ON orbit_outbox"]) {
    db.query(`CREATE TEMP TRIGGER fail_patch BEFORE ${target}
      BEGIN SELECT RAISE(ABORT,'save failed'); END`);
    assert.throws(apply, /save failed/);
    db.query("DROP TRIGGER fail_patch");
    assert.deepEqual(db.query("SELECT name,deleted_at FROM orbit_sets"), []);
    assert.deepEqual(snapshot(db), before);
    assert.deepEqual(db.query("SELECT 1 FROM orbit_outbox"), []);
    assert.deepEqual(db.query("SELECT 1 FROM orbit_touched"), []);
    assert.deepEqual(db.query("SELECT 1 FROM orbit_shadow"), []);
    assert.equal(api.studyPatchPreview()?.token, token);
  }
  await audit(() => {
    assert.equal(apply(), 1);
    assert.deepEqual(db.query("SELECT count(*) FROM orbit_outbox"), [[1]]);
  });
  const checkSet = () => {
    assert.deepEqual(peer.db.query("SELECT name,deleted_at FROM orbit_sets"), [["Exam", 0]]);
    assert.deepEqual(peer.db.query("SELECT count(*) FROM orbit_set_cards"), [[2]]);
  };
  checkSet();
  assert.deepEqual(peer.db.query("SELECT queue FROM cards ORDER BY id LIMIT 2"), [[-1], [0]]);
  // Undo reverses the schedule. The separately useful study list remains.
  await audit(() => db.invoke("Undo"));
  checkSet();
  assert.deepEqual(peer.db.query("SELECT queue FROM cards ORDER BY id LIMIT 2"), [[0], [0]]);
});

for (const first of ["grade", "patch"]) {
  test(`offline grade and named suspension converge with ${first} first`, async (t) => {
    const { owner, peer, cardId, apply } = await namedPatch(t);
    apply();
    answer(peer.db, cardId, "GOOD", Date.now() - 10000, 750);
    // Each device worked against the same starting card. If the grade
    // won, the server rejected the *entire* patch. Checking just the
    // card queue would overlook a stray set on one of the devices.
    const [winner, late] = first === "grade" ? [peer, owner] : [owner, peer];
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
