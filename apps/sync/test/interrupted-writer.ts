// Hold the live owner open until its parent stops this disposable process.
// Avoid a graceful close, which would checkpoint and hide recovery bugs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { openCollection } from "@orbit/anki-core";
import { replica } from "../../../packages/collection/src/native/orbit-sync.ts";
import { editBacklog } from "./backlog-fixture.ts";
import { studyScheduler } from "../../../packages/anki-renderer/src/node/study/index.ts";

assert(process.send);
const [, , folder, url, phase, commandId] = process.argv;
const config = JSON.parse(readFileSync(join(folder, "orbit-sync.json"), "utf8"));
const db = openCollection(join(folder, "collection.anki2"), {
  allowSnapshotReaders: phase === "uploaded",
});
const owner = replica(db, { ...config, url });
assert.equal(db.query("PRAGMA synchronous")[0][0], 2);
if (phase === "uploaded") {
  // Cross several checkpoints before the final grade. Leave its receipt
  // on the server without ever applying it on this device.
  editBacklog(db, 720);
  while (owner.status().pending) await owner.step(false, AbortSignal.timeout(5000));
}
// The parent knows the command ID before the worker starts. Discard
// the actual grade result, just as a broken local reply channel would.
const scheduler = studyScheduler(db);
const turn = scheduler.schedulerQueue({ deckId: 1 })!;
scheduler.schedulerGrade({
  commandId,
  deckId: 1,
  cardId: turn.cardId,
  turn: turn.turn,
  rating: 3,
  elapsedMs: 1200,
});
const [packet] = owner.pending().packets;
if (phase === "uploaded") {
  const sent = await owner.exchange(AbortSignal.timeout(5000));
  assert.equal(sent.changes[0].id, packet.id);
}
process.on("message", () => db.close());
process.send({ id: packet.id, cursor: owner.status().cursor });
