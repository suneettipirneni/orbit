import assert from "node:assert/strict";
import test from "node:test";
import { fixture } from "./fixture.ts";
import { auditPair } from "./writers/audit.ts";
import { snapshot } from "./writers/snapshot.ts";
import type { Model } from "../../../packages/collection/src/native/editor/model.ts";

test("a failed template swap restores the entire note type and can retry", async (t) => {
  const { db, peer, owner } = await auditPair(fixture(t));
  // The stock reversed type has two templates with distinct names and
  // formats. Their names must follow their full template rows on replay.
  const [[ntid]] = db.query(
    "SELECT ntid FROM templates GROUP BY ntid HAVING count(*)=2 ORDER BY ntid LIMIT 1",
  );
  const before = snapshot(peer.db);
  const model = db.invoke<Model>("GetNotetype", { ntid });
  const names = model.templates.map((part) => part.name).reverse();
  model.templates.reverse();
  db.invoke("UpdateNotetype", model);
  const { changes } = await owner.exchange(AbortSignal.timeout(5000));
  assert.equal(changes.length, 1);
  const [change] = changes;
  peer.db.query(
    "CREATE TEMP TRIGGER stop_swap BEFORE INSERT ON templates WHEN new.ord=1 BEGIN SELECT RAISE(ABORT,'disk full'); END",
  );
  assert.throws(() => peer.apply(1, change), /disk full/);
  assert.deepEqual(peer.status(), { cursor: 0, pending: 0, conflicts: 0 });
  assert.deepEqual(snapshot(peer.db), before);
  peer.db.query("DROP TRIGGER stop_swap");
  peer.apply(1, change);
  assert.deepEqual(snapshot(peer.db), snapshot(db));
  assert.deepEqual(
    peer.db.invoke<Model>("GetNotetype", { ntid }).templates.map((part) => part.name),
    names,
  );
});
