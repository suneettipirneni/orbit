import assert from "node:assert/strict";
import test from "node:test";
import { addSampleDeck, mergeNote, NoteChanged, submitNote, type Draft } from "../src/editor.ts";

const base: Draft = {
  id: "42",
  deckID: "1",
  fields: ["front", "back"],
  labels: ["Front", "Back"],
  tags: "one",
  revision: { identity: "same", contents: "base" },
};
const mine = { ...base, fields: ["front", "changed"] };
const current = {
  ...base,
  fields: ["peer", "back"],
  tags: "two",
  revision: { identity: "same", contents: "latest" },
};

test("merge independent edits, then check the latest revision again before saving", async () => {
  const merged = { ...current, fields: ["peer", "changed"] };
  let writes = 0;
  await submitNote(
    base,
    mine,
    async (input) => {
      if (!writes++) return JSON.stringify(current);
      assert.deepEqual(input, merged);
      return "null";
    },
    (saved, pending) => {
      assert.deepEqual(saved, current);
      assert.deepEqual(pending, merged);
    },
  );
  assert.equal(writes, 2);
  let calls = 0;
  await assert.rejects(
    submitNote(
      base,
      mine,
      async () =>
        JSON.stringify(
          calls++
            ? {
                ...current,
                fields: ["peer", "new answer"],
                revision: { identity: "same", contents: "third" },
              }
            : current,
        ),
      () => {},
    ),
    (error) => {
      assert(error instanceof NoteChanged);
      assert.deepEqual(error.comparison.differences, [{ index: 1, saved: "new answer" }]);
      assert.equal(error.comparison.draft.revision?.contents, "third");
      return true;
    },
  );
  for (const invalid of [
    { ...current, id: "2" },
    { ...current, fields: [] },
    { ...current, labels: ["Back", "Front"] },
    { ...current, revision: undefined },
  ])
    assert.throws(() => mergeNote(base, mine, invalid), /fields changed/);
});

test("the shared sample uses the created deck and normal note commands", async () => {
  const notes: Draft[] = [];
  await addSampleDeck({
    async submitDeck(name) {
      assert.equal(name, "Astronomy");
      return '"123"';
    },
    async submitNote(json, ticket) {
      assert.equal(ticket, null);
      notes.push(JSON.parse(json));
      return "null";
    },
  });
  assert.equal(notes.length, 6);
  assert(
    notes.every(
      (note) => note.deckID === "123" && note.tags === "astronomy" && note.fields.length === 2,
    ),
  );
});
