import assert from "node:assert/strict";
import test from "node:test";
import { createSyncClient } from "../../../packages/sync-client/src/index.ts";
import { NoteChanged, submitNote, withSavedValue } from "@orbit/study-sync/editor";
import { DeckChanged, submitDeck } from "../src/editor-save.ts";

test("an open note comparison keeps the draft, accepts individual choices and announces only a committed save", async (t) => {
  const client = createSyncClient();
  t.after(() => client.dispose());
  let reads = 0;
  const library = client.preload({
    key: "library",
    dependencies: ["collection"],
    load: () => ++reads,
  });
  await library.ready;
  const draft = {
    id: "12",
    deckID: "1",
    labels: ["Front", "Back"],
    fields: ["Typed question", "Answer already merged from Mac"],
    tags: "typed",
    revision: { identity: "same", contents: "original" },
  };
  const base = { ...draft, fields: ["Old question", "Old answer"], tags: "old" };
  const mine = { ...draft, fields: [draft.fields[0], base.fields[1]] };
  const current = {
    ...draft,
    fields: ["Saved question", draft.fields[1]],
    tags: "",
    revision: { identity: "same", contents: "latest" },
  };
  const submit = (reply: string) =>
    client.mutate(
      () =>
        submitNote(
          base,
          mine,
          async () => reply,
          () => {},
        ),
      undefined,
      { affects: ["collection"] },
    );
  await assert.rejects(submit(JSON.stringify(current)), (error) => {
    assert(error instanceof NoteChanged);
    const {
      draft: local,
      differences: [front, tags],
    } = error.comparison;
    const selected = withSavedValue(local, front);
    assert.deepEqual(selected.fields, ["Saved question", draft.fields[1]]);
    assert.equal(selected.tags, "typed");
    assert.equal(withSavedValue(selected, tags).tags, "");
    assert.equal(selected.revision, local.revision);
    assert.deepEqual(local, { ...draft, revision: current.revision });
    return true;
  });
  assert.equal(reads, 1);
  await submit("null");
  assert.equal(reads, 2);
});

test("a moved parent returns the full saved path for the next deck comparison", async () => {
  await assert.rejects(
    submitDeck(Promise.resolve('{"saved":"Languages::Italian"}')),
    (error) => error instanceof DeckChanged && error.saved === "Languages::Italian",
  );
  await submitDeck(Promise.resolve("null"));
});
