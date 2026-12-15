import assert from "node:assert/strict";
import test from "node:test";
import { parsePatch, writePatch } from "../../../packages/contracts/src/index.ts";
import { studySetStore } from "../../../packages/collection/src/native/study-sets.ts";
import { fixture } from "./fixture.ts";
import { snapshot } from "./writers/snapshot.ts";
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
