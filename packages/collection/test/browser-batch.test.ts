import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { readBrowserSelection } from "../src/browser-selection.ts";
import { readBatchTagSummary } from "../src/batch-tag-summary.ts";
import { readMoveDestinations } from "../src/move-destinations.ts";
import { python } from "./legacy-engine.ts";

test("bulk selections and regular-deck counts match Anki with a sibling in a filtered deck", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-batch-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "collection.anki2");
  const expected = JSON.parse(
    execFileSync(python, [join(import.meta.dirname, "fixtures/browser-batch.py"), path], {
      encoding: "utf8",
    }),
  );
  for (const selection of [{ cardIds: expected.cardIds }, { noteIds: expected.noteIds }])
    assert.deepEqual(readBatchTagSummary(path, selection), expected.summary);
  assert.deepEqual(readMoveDestinations(path), expected.destinations);
  assert.throws(
    () => readBatchTagSummary(path, { cardIds: [...expected.cardIds, 1] }),
    /selected cards no longer exist/,
  );
  assert.throws(
    () => readBatchTagSummary(path, { noteIds: [...expected.noteIds, 1] }),
    /selected notes no longer exist/,
  );

  for (const selection of [{ cardIds: expected.cardIds }, { noteIds: expected.noteIds }]) {
    assert.deepEqual(readBrowserSelection(path, selection), expected.selection);
  }
  assert.throws(
    () => readBrowserSelection(path, { cardIds: [expected.cardIds[0], 1] }),
    /selection changed/,
  );
  const owner = new DatabaseSync(path);
  try {
    owner.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; BEGIN IMMEDIATE");
    owner
      .prepare("UPDATE cards SET did=? WHERE id=?")
      .run(expected.destination, expected.cardIds[1]);
    owner.prepare("UPDATE notes SET tags=' newTag ' WHERE id=?").run(expected.noteIds[0]);
    assert.deepEqual(readMoveDestinations(path), expected.destinations);
    assert.deepEqual(readBatchTagSummary(path, { noteIds: expected.noteIds }), expected.summary);
    owner.exec("COMMIT");
    assert.equal(readMoveDestinations(path).find((d) => d.id === expected.destination)?.count, 1);
    assert.ok(
      readBatchTagSummary(path, { cardIds: expected.cardIds }).tags.some(
        (t) => t.name === "newTag" && t.notes === 1,
      ),
    );
  } finally {
    owner.close();
  }
});

test("bulk tags handle more than SQLite's bind limit and count every sibling once", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-large-batch-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "collection.anki2");
  const db = new DatabaseSync(path);
  try {
    db.exec(`CREATE TABLE notes(id INTEGER PRIMARY KEY,tags TEXT);
      CREATE TABLE cards(id INTEGER PRIMARY KEY,nid INTEGER);
      CREATE INDEX cards_by_note ON cards(nid);
      WITH RECURSIVE ids(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM ids WHERE i<33001)
      INSERT INTO notes SELECT i, CASE WHEN i%2=0 THEN ' common even ' ELSE ' common ' END FROM ids;
      INSERT INTO cards SELECT id*2,id FROM notes;
      INSERT INTO cards SELECT id*2+1,id FROM notes`);
  } finally {
    db.close();
  }
  const ids = Array.from({ length: 33001 }, (_, i) => (i + 1) * 2);
  assert.deepEqual(readBatchTagSummary(path, { cardIds: ids }), {
    notes: 33001,
    cards: 66002,
    tags: [
      { name: "common", notes: 33001 },
      { name: "even", notes: 16500 },
    ],
  });
});
