import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { openCollection } from "@orbit/anki-core";
import { studyScheduler } from "../../../packages/anki-renderer/src/node/study/index.ts";

function localReviewer(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "orbit-local-grade-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "collection.anki2");
  const db = openCollection(path, { create: true });
  t.after(() => db.close());
  const { ntid } = db.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
  for (const front of ["First", "Second"]) {
    const note = db.invoke<{ fields: string[] }>("NewNote", { ntid });
    note.fields = [front, "Answer"];
    db.invoke("AddNote", { note, deckId: 1 });
  }
  const study = studyScheduler(db);
  function command() {
    const { turn, cardId } = study.schedulerQueue({ deckId: 1 })!;
    return {
      deckId: 1,
      turn,
      cardId,
      rating: 4,
      elapsedMs: 700,
      commandId: randomBytes(16).toString("hex"),
    };
  }
  return { db, path, study, command };
}

test("recovering a local grade neither submits a second answer nor revives its undo", (t) => {
  const { db, path, study, command } = localReviewer(t);
  const first = command();
  const saved = study.schedulerGrade(first);
  assert(saved);
  assert.equal(saved.operationId, undefined);
  assert.deepEqual(study.schedulerGradeResult(first), saved);
  assert.equal(study.schedulerLog({ entries: [saved] }).canUndo, true);
  const second = command();
  assert.notEqual(first.cardId, second.cardId);
  assert.deepEqual(study.schedulerGrade(first), saved);
  assert.throws(() => study.schedulerGrade({ ...first, rating: 1 }), /different answer/);
  const later = study.schedulerGrade(second);
  assert(later);
  assert.equal(study.schedulerLog({ entries: [saved] }).canUndo, false);
  study.schedulerUndo({ entry: later });
  assert.deepEqual(study.schedulerGrade(second), later);
  assert.deepEqual(db.query("SELECT cid,ease FROM revlog"), [[first.cardId, 4]]);
  db.close();
  using reopened = openCollection(path);
  assert.equal(studyScheduler(reopened).schedulerGradeResult(first), null);
  assert.deepEqual(reopened.query("SELECT cid,ease FROM revlog"), [[first.cardId, 4]]);
  assert.deepEqual(reopened.query("SELECT name FROM sqlite_schema WHERE name GLOB 'orbit_*'"), []);
});

test("a missing local grade receipt rolls back the schedule and permits a retry", (t) => {
  const { db, study, command } = localReviewer(t);
  const first = command();
  study.schedulerGrade(first);
  const next = command();
  const before = () =>
    ["cards", "revlog", "decks"].map((table) => db.query("SELECT * FROM " + table));
  const original = before();
  db.query(
    "CREATE TEMP TRIGGER reject_grade BEFORE INSERT ON temp.orbit_session_grades BEGIN SELECT RAISE(IGNORE); END",
  );
  assert.throws(() => study.schedulerGrade(next));
  db.query("DROP TRIGGER reject_grade");
  assert.deepEqual(before(), original);
  assert.equal(study.schedulerGradeResult(next), null);
  assert(study.schedulerGrade(next));
  assert.deepEqual(db.query("SELECT count(*) FROM revlog"), [[2]]);
});

test("temporary grade receipts are bounded and disappear when the collection pairs", (t) => {
  const { db, study, command } = localReviewer(t);
  const first = command();
  let last = first;
  for (let i = 0; i < 129; i++) {
    last = i === 0 ? first : command();
    const entry = study.schedulerGrade(last);
    assert(entry);
    study.schedulerUndo({ entry });
  }
  assert.equal(study.schedulerGradeResult(first), null);
  assert(study.schedulerGradeResult(last));
  assert.deepEqual(db.query("SELECT count(*) FROM temp.orbit_session_grades"), [[128]]);
  // Pairing changes the receipt store. A local-only answer cannot
  // claim that this new replica has an operation waiting to upload.
  db.invoke("OrbitSync", { action: "enable", key: randomBytes(32).toString("hex") });
  assert.equal(study.schedulerGradeResult(last), null);
  assert.deepEqual(db.query("SELECT count(*) FROM orbit_outbox"), [[0]]);
  const paired = study.schedulerGrade(command());
  assert(paired?.operationId);
  assert.deepEqual(db.query("SELECT id FROM orbit_outbox"), [[paired.operationId]]);
});
