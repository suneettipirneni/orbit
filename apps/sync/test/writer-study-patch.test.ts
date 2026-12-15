import assert from "node:assert/strict";
import test from "node:test";
import { parsePatch, writePatch } from "../../../packages/contracts/src/index.ts";
import { studySetStore } from "../../../packages/collection/src/native/study-sets.ts";
import { fixture } from "./fixture.ts";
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
  const queues = () => peer.db.query("SELECT queue FROM cards ORDER BY id LIMIT 2");
  await audit(() => assert.equal(api.decideStudyPatch({ action: "apply", token, ids }), 2));
  assert.deepEqual(queues(), [[0], [-1]]);
  await audit(() => db.invoke("Undo"));
  assert.deepEqual(queues(), [[-1], [0]]);
  await audit(() => db.invoke("Redo"));
  assert.deepEqual(queues(), [[0], [-1]]);
});
