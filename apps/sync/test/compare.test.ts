import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { openCollection } from "@orbit/anki-core";
import { studySetStore } from "../../../packages/collection/src/native/study-sets.ts";
import { compareLibraries } from "../pairing/compare/preview.ts";
import { digest } from "../pairing/format.ts";
import { add, copies } from "./compare-fixture.ts";
import { answer } from "./fixture.ts";

test("match by GUID and ordinal despite different local IDs, and distinguish content from progress", async (t) => {
  const { first, second, time } = copies(t);
  {
    using db = openCollection(second);
    // Rewrite the local IDs without changing any portable identity.
    db.query("UPDATE notes SET id=id-10000");
    db.query("UPDATE cards SET id=id-10000,nid=nid-10000");
    db.query("UPDATE revlog SET cid=cid-10000");
    const [[card, nid]] = db.query("SELECT id,nid FROM cards WHERE reps=0");
    const note = db.invoke<{ fields: string[] }>("GetNote", { nid });
    note.fields[1] = "A private edit";
    db.invoke("UpdateNotes", { notes: [note] });
    answer(db, card, "GOOD", time + 1000, 740);
  }
  const before = [first, second].map((p) => digest(readFileSync(p)));
  const { preview, ids } = await compareLibraries(first, second);
  assert.equal(preview.notes.same, 1);
  assert.equal(preview.notes.changed, 1);
  assert.equal(preview.cards.same, 1);
  assert.equal(preview.cards.changed, 1);
  assert.equal(preview.reviews.same, 1);
  assert.equal(preview.reviews.secondOnly, 1);
  assert.deepEqual(ids, []);
  assert(!JSON.stringify(preview).includes("private edit"));
  assert.deepEqual(
    [first, second].map((p) => digest(readFileSync(p))),
    before,
  );
});

test("a reviewed package contains just the new note, its history and referenced media", async (t) => {
  const { first, second, time, output } = copies(t);
  let selected;
  {
    using db = openCollection(second);
    selected = add(db, 'Which planet? <img src="mars.png">');
    answer(db, selected.card, "EASY", time + 1000, 950);
    writeFileSync(join(db.mediaDirectory, "mars.png"), "red");
    writeFileSync(join(db.mediaDirectory, "unused.mp3"), "private memo");
  }
  const { preview, ids } = await compareLibraries(first, second);
  assert.deepEqual(ids, [selected.note]);
  assert.equal(preview.media.secondOnly, 2);
  assert.deepEqual(preview.eligible, { notes: 1, cards: 1, reviews: 1 });
  const { archive } = await compareLibraries(first, second, { token: preview.token, output });
  assert.deepEqual(archive, { ...preview.eligible, mediaFiles: 1 });
  assert.equal(statSync(output).mode & 0o777, 0o600);
  const contents = digest(readFileSync(output));
  await assert.rejects(compareLibraries(first, second, { token: preview.token, output }), /EEXIST/);
  assert.equal(digest(readFileSync(output)), contents);
});

test("a stale or reversed preview cannot produce a package", async (t) => {
  const { first, second, output } = copies(t);
  {
    using db = openCollection(second);
    add(db, "Candidate");
  }
  const { preview } = await compareLibraries(first, second);
  const request = { token: preview.token, output };
  await assert.rejects(compareLibraries(second, first, request), /comparison changed/);
  {
    using db = openCollection(first);
    add(db, "Another edit");
  }
  await assert.rejects(compareLibraries(first, second, request), /comparison changed/);
  assert(!existsSync(output));
});

test("preview includes committed WAL changes, ignores unfinished ones and never captures private study data", async (t) => {
  const { first, second, output } = copies(t);
  using db = openCollection(second);
  const { card } = add(db, "Recently committed");
  db.query("BEGIN");
  try {
    db.query("UPDATE notes SET flds='unfinished' WHERE flds LIKE 'Original%'");
    const { preview } = await compareLibraries(first, second);
    assert.equal(preview.notes.same, 2);
    assert.equal(preview.notes.secondOnly, 1);
    assert.equal(preview.notes.changed, 0);
  } finally {
    db.query("ROLLBACK");
  }
  const { preview } = await compareLibraries(first, second);
  assert.equal(preview.studySets.secondOnly, 0);
  const shelf = studySetStore(db, "Study", "existing");
  try {
    shelf.routes.editStudySet({
      action: "create",
      collectionId: "existing",
      ids: [card],
      name: "Private group",
    });
  } finally {
    shelf.close();
  }
  const next = await compareLibraries(first, second);
  assert.equal(next.preview.studySets.secondOnly, 1);
  assert(!JSON.stringify(next).includes("Private group"));
  await assert.rejects(
    compareLibraries(first, second, { token: preview.token, output }),
    /comparison changed/,
  );
  assert(!existsSync(output));
});

test("selecting IDs cannot bypass identity checks or reuse approval for a larger package", async (t) => {
  const { first, second, output } = copies(t);
  let id, matched;
  {
    using db = openCollection(second);
    matched = Number(db.query("SELECT MIN(id) FROM notes")[0][0]);
    id = add(db, "Exportable").note;
    add(db, "Another");
  }
  const { preview } = await compareLibraries(first, second, undefined, [id]);
  assert.equal(preview.eligible.notes, 2);
  assert.equal(preview.selected.notes, 1);
  await assert.rejects(
    compareLibraries(first, second, { token: preview.token, output }),
    /comparison changed/,
  );
  for (const ids of [[], [matched], [id, id], [id, 1], [Number.MAX_SAFE_INTEGER + 1]]) {
    await assert.rejects(compareLibraries(first, second, undefined, ids), /note IDs/);
  }
  assert(!existsSync(output));
});
