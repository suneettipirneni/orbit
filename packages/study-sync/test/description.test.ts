import assert from "node:assert/strict";
import test from "node:test";
import type { ConflictEntry } from "@orbit/contracts/study-conflicts";
import { describeConflict, describeRetainedAnswers } from "../src/description.ts";
const base: ConflictEntry = {
  kind: "review",
  subject: "42",
  id: "first",
  version: "v1",
  cursor: 9,
  tables: [],
  fields: [],
  canRestore: false,
};
const grade = { timestamp: 1000, milliseconds: 1250, interval: -60, rating: 1 };

test("linked reviews follow branch order and keep short and long intervals distinct", () => {
  const next = { ...grade, rating: 3, interval: 5, timestamp: 500 };
  const entry = { ...base, retained: next, retainedReviews: [grade, next] };
  const { fields, explanation, title } = describeConflict(entry);
  assert.equal(title, "Card 42");
  assert.equal(fields[0].current, "No active review");
  assert.match(fields[0].retained!, /1\. Again.*Interval 60 s.*2\. Good.*Interval 5 d/s);
  assert.match(explanation, /archive together/);
  assert.match(
    describeConflict({ ...entry, canRestore: true }).explanation,
    /last one sets the schedule/,
  );
  assert.match(
    describeRetainedAnswers({ entries: [entry, base], total: 3, next: 1 }),
    /^Again → Good .*2 more$/,
  );
  assert.match(
    describeRetainedAnswers({ entries: [{ ...base, retained: grade }], total: 1, next: null }),
    /^Again · /,
  );
  assert.equal(describeRetainedAnswers(), "");
});

test("restoration messaging describes the whole import and never promises to recreate deleted decks", () => {
  const batch = { notes: 3, cards: 4, sample: ["   ", " specimen "] };
  const entry: ConflictEntry = { ...base, kind: "import", batch, restoreDeck: "Recovered" };
  assert.equal(describeConflict(entry).sample, "Sample from this import\nspecimen");
  assert.match(describeConflict(entry).explanation, /entire import stays/);
  assert.match(
    describeConflict({ ...entry, canRestore: true }).explanation,
    /“Recovered”. Deleted decks stay removed/,
  );
  assert.equal(describeConflict({ ...entry, batch: { ...batch, sample: [] } }).sample, undefined);
  assert.match(
    describeConflict({ ...entry, kind: "note" }).explanation,
    /deleted deck stays removed/,
  );
});

test("single ratings, saved search renames and field conflicts retain their comparison values", () => {
  const field = { name: "Front", base: null, current: "<em>yes</em>", retained: "no" };
  for (const canRestore of [true, false]) {
    const shared = { ...base, canRestore, fields: [field] };
    const single = describeConflict({
      ...shared,
      current: grade,
      retained: { ...grade, rating: 4 },
    });
    assert.match(single.fields[0].current!, /^Again/);
    assert.match(single.fields[0].retained!, /^Easy/);
    const rename = describeConflict({ ...shared, kind: "search", fields: [field, field] });
    assert.equal(rename.title, "Saved search rename");
    assert.equal(describeConflict({ ...shared, kind: "search" }).title, "Saved search");
    assert.deepEqual(describeConflict({ ...shared, kind: "note" }).fields, [field]);
    assert.equal(describeConflict({ ...shared, kind: "other" }).title, "Collection change 9");
  }
});
