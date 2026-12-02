import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";

import { openAnkiCollection, type PackageUpdatePolicy } from "../src/node/index.ts";

function fixture(name: string) {
  return join(import.meta.dirname, "fixtures", "anki-2.1.49", name + ".apkg");
}

async function openFixtureCollection(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "orbit-historical-deck-"));
  try {
    const col = await openAnkiCollection(join(dir, "collection.anki2"), { create: true });
    t.after(async () => {
      await col.close();
      await rm(dir, { recursive: true, force: true });
    });
    return col;
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    throw error;
  }
}

test("shared deck updates respect note policy and keep original note and card identities", async (t) => {
  const col = await openFixtureCollection(t);
  const first = fixture("update1");
  const second = fixture("update2");
  assert.equal((await col.importPackage(first)).added, 1);
  const [noteId] = await col.findNotes("");
  const initial = await col.getNote(noteId);
  assert.equal(initial.guid, "cU1%zNUzk1");
  assert.deepEqual(initial.fields, { Front: "hello", Back: "world" });
  assert.equal((await col.importPackage(second, { updateNotes: "never" })).duplicates, 1);
  assert.deepEqual(await col.getNote(noteId), initial);
  assert.equal((await col.importPackage(second)).updated, 1);
  assert.equal((await col.importPackage(first, { updateNotes: "ifNewer" })).duplicates, 1);
  assert.deepEqual(await col.getNote(noteId), {
    ...initial,
    fields: { Front: "goodbye", Back: "world" },
  });
  await col.updateNote(noteId, { fields: { Front: "My wording" } });
  assert.equal((await col.importPackage(second)).duplicates, 1);
  assert.equal((await col.getNote(noteId)).fields.Front, "My wording");
  assert.equal((await col.importPackage(first, { updateNotes: "always" })).updated, 1);
  assert.deepEqual(await col.getNote(noteId), initial);
  assert.deepEqual(await col.findCards("is:new"), initial.cardIds);
  assert.deepEqual(await col.findNotes(""), [noteId]);
});

test("note-type policies update both the HTML rendered and the editable cached template", async (t) => {
  const col = await openFixtureCollection(t);
  const older = fixture("diffmodeltemplates-1");
  const newer = fixture("diffmodeltemplates-2");
  await col.importPackage(older);
  const [noteId] = await col.findNotes("");
  const { noteTypeId, cardIds } = await col.getNote(noteId);
  async function checkTemplate(changed: boolean) {
    const model = (await col.noteTypes()).find((type) => type.id === noteTypeId);
    assert.equal(
      model?.templates[0].question,
      changed ? "Changed Front Template\n{{Front}}" : "{{Front}}",
    );
    const { html } = await col.renderCard(cardIds[0], "question");
    assert.match(html, /question\?/);
    assert.equal(html.includes("Changed Front Template"), changed);
  }
  await checkTemplate(false);
  await col.importPackage(newer, { updateNoteTypes: "never" });
  await checkTemplate(false);
  await col.importPackage(newer, { updateNotes: "never" });
  await checkTemplate(true);
  await col.importPackage(older, { updateNoteTypes: "ifNewer" });
  await checkTemplate(true);
  await col.importPackage(older, { updateNoteTypes: "always" });
  await checkTemplate(false);
});

test("merging changed legacy note types adds the reverse card to the original note", async (t) => {
  const col = await openFixtureCollection(t);
  await col.importPackage(fixture("diffmodels2-1"));
  const [noteId] = await col.findNotes("");
  const initial = await col.getNote(noteId);
  const latest = fixture("diffmodels2-2");
  const update = { updateNotes: "always", updateNoteTypes: "always" } as const;
  assert.equal((await col.importPackage(latest, update)).conflicts, 1);
  assert.deepEqual((await col.getNote(noteId)).cardIds, initial.cardIds);
  assert.equal((await col.importPackage(latest, { ...update, mergeNoteTypes: true })).updated, 1);
  assert.deepEqual(await col.findNotes(""), [noteId]);
  const note = await col.getNote(noteId);
  assert.equal(note.guid, initial.guid);
  assert.deepEqual(note.fields, initial.fields);
  assert.equal(note.cardIds.length, 2);
  const [forwardId] = initial.cardIds;
  assert.ok(note.cardIds.includes(forwardId));
  const reverseId = note.cardIds.find((id) => id !== forwardId)!;
  assert.match((await col.renderCard(forwardId, "question")).html, /front$/);
  assert.match((await col.renderCard(reverseId, "question")).html, /back$/);
});

test("legacy media collisions retain the local file and resolve AV references to imported bytes", async (t) => {
  const col = await openFixtureCollection(t);
  const local = Buffer.from("pre-existing media");
  await col.writeMedia("foo.wav", local);
  assert.equal((await col.importPackage(fixture("media"))).added, 1);
  const [cardId] = await col.findCards("");
  const { audio } = await col.renderCard(cardId, "question");
  assert.equal(audio.question.length, 1);
  const [tag] = audio.question;
  assert.ok(tag.kind === "file");
  assert.notEqual(tag.filename, "foo.wav");
  assert.deepEqual(await col.readMedia(tag.filename), Buffer.from("abc\n"));
  assert.deepEqual(await col.readMedia("foo.wav"), local);
});

test("unknown import policies fail before writing to the collection", async (t) => {
  const col = await openFixtureCollection(t);
  const invalid = "invalid" as PackageUpdatePolicy;
  for (const key of ["updateNotes", "updateNoteTypes"] as const) {
    await assert.rejects(
      col.importPackage(fixture("update1"), { [key]: invalid }),
      new RegExp(key),
    );
  }
  assert.deepEqual(await col.findNotes(""), []);
});
