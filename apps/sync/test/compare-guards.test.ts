import assert from "node:assert/strict";
import { existsSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { openCollection } from "@orbit/anki-core";
import { compareLibraries } from "../pairing/compare/preview.ts";
import { add, copies } from "./compare-fixture.ts";
import { answer } from "./fixture.ts";

test("an ambiguous GUID on one side rules out every related card and review on both sides", async (t) => {
  const { first, second, output } = copies(t);
  {
    using db = openCollection(second);
    const duplicate = add(db, "Identical identity");
    db.query("UPDATE notes SET guid=(SELECT guid FROM notes ORDER BY id LIMIT 1) WHERE id=?", [
      duplicate.note,
    ]);
    const empty = add(db, "Missing identity");
    db.query("UPDATE notes SET guid='' WHERE id=?", [empty.note]);
  }
  const { preview, ids } = await compareLibraries(first, second);
  assert.deepEqual(ids, []);
  assert.deepEqual(preview.notes, {
    same: 1,
    changed: 0,
    firstOnly: 0,
    secondOnly: 0,
    uncertainFirst: 1,
    uncertainSecond: 3,
  });
  assert.deepEqual(preview.cards, preview.notes);
  assert.equal(preview.reviews.same, 0);
  assert.equal(preview.reviews.uncertainFirst, 1);
  assert.equal(preview.reviews.uncertainSecond, 1);
  await assert.rejects(
    compareLibraries(first, second, { token: preview.token, output }),
    /No unambiguous/,
  );
  assert(!existsSync(output));
});

test("new GUIDs with duplicate text or a colliding review timestamp stay out of the selection", async (t) => {
  const { first, second, time } = copies(t);
  {
    using db = openCollection(first);
    const extra = add(db, "Only here");
    answer(db, extra.card, "GOOD", time + 1000, 1234);
  }
  {
    using db = openCollection(second);
    add(db, "Original");
    const extra = add(db, "Only there");
    answer(db, extra.card, "GOOD", time + 1000, 1234);
  }
  const { preview, ids } = await compareLibraries(first, second);
  assert.equal(preview.notes.secondOnly, 2);
  assert.equal(preview.notes.firstOnly, 1);
  assert.equal(preview.reviews.same, 1);
  assert.equal(preview.reviews.conflictingFirst, 1);
  assert.equal(preview.reviews.conflictingSecond, 1);
  assert.equal(preview.excluded.historyCollision, 1);
  assert.equal(preview.excluded.sameFields, 1);
  assert.deepEqual(ids, []);
});

test("a field layout change prevents a confident match by template position alone", async (t) => {
  const { first, second } = copies(t);
  {
    using db = openCollection(second);
    db.query("UPDATE fields SET name='Question' WHERE ord=0 AND ntid IN (SELECT mid FROM notes)");
  }
  const { preview, ids } = await compareLibraries(first, second);
  assert.equal(preview.notes.changed, 2);
  assert.equal(preview.cards.uncertainFirst, 2);
  assert.equal(preview.cards.uncertainSecond, 2);
  assert.equal(preview.reviews.same, 0);
  assert.deepEqual(ids, []);
});

test("changed, missing or conflicting referenced bytes cannot be published", async (t) => {
  const { root, first, second, output } = copies(t);
  const incoming = join(root, "B", "collection.media", "image.png");
  {
    using db = openCollection(second);
    add(db, 'Look <img src="image.png">');
  }
  const compare = async () => (await compareLibraries(first, second)).preview;
  const save = (token: string) => compareLibraries(first, second, { token, output });
  const missing = await compare();
  assert.equal(missing.packageMedia.missing, 1);
  await assert.rejects(save(missing.token), /missing referenced/);
  writeFileSync(incoming, "version 1");
  const valid = await compare();
  writeFileSync(incoming, "version 2");
  await assert.rejects(save(valid.token), /comparison changed/);
  writeFileSync(join(root, "A", "collection.media", "IMAGE.png"), "conflict");
  const conflict = await compare();
  assert.equal(conflict.media.changed, 1);
  assert.equal(conflict.packageMedia.conflicting, 1);
  await assert.rejects(save(conflict.token), /filename collision/);
  assert(!existsSync(output));
});

test("source links, media links and existing replicas are outside the import boundary", async (t) => {
  const { root, first, second } = copies(t);
  const link = join(root, "collection.anki2");
  symlinkSync(first, link);
  await assert.rejects(compareLibraries(link, second), /regular collection/);
  {
    using db = openCollection(second);
    symlinkSync(first, join(db.mediaDirectory, "outside.png"));
  }
  await assert.rejects(compareLibraries(first, second), /symlinks/);
  {
    using db = openCollection(first);
    db.invoke("OrbitSync", { action: "enable", key: "ab".repeat(32) });
  }
  await assert.rejects(compareLibraries(first, second), /unlinked/);
});
