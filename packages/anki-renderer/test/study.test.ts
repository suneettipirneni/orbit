import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { setMidStudyDay } from "./study-clock.ts";
import { openCollection } from "@orbit/anki-core";
import { openAnkiCollection, studyScheduler } from "../src/node/index.ts";

test("one Node collection owns study turns, edits, receipts and conditional undo", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-node-study-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "collection.anki2");
  {
    using seed = openCollection(path, { create: true });
    setMidStudyDay(seed);
  }
  const col = await openAnkiCollection(path);
  t.after(() => col.close());
  const deckId = await col.createDeck("Space::Planets");
  const type = (await col.noteTypes()).find((type) => type.name === "Basic")!;
  const note = await col.addNote({
    noteTypeId: type.id,
    deckId,
    fields: { Front: "Largest planet?", Back: "Jupiter" },
  });
  assert.deepEqual(await col.schedulerDeck({ deckId }), { id: deckId, name: "Space::Planets" });
  await assert.rejects(col.schedulerQueue({ deckId: 1 }), /selected deck changed/);
  const card = await col.schedulerQueue({ deckId });
  assert(card);
  assert.deepEqual(card.counts, [1, 0, 0]);
  assert.equal(card.deck, "Space::Planets");
  assert.equal(card.intervals.length, 4);
  assert.equal(card.showCounts, true);
  assert.equal(card.showIntervals, true);
  assert.equal((await col.schedulerQueue({ deckId }))?.turn, card.turn);
  const answer = { deckId, cardId: card.cardId, turn: card.turn, rating: 4, elapsedMs: 1234 };
  await col.updateNote(note.id, { fields: { Front: "Which planet is the largest?" } });
  await assert.rejects(col.schedulerGrade(answer), /current card changed/);
  const edited = await col.schedulerQueue({ deckId });
  assert(edited);
  assert.notEqual(edited.turn, answer.turn);
  const current = { ...answer, turn: edited.turn };
  const [graded, duplicate] = await Promise.allSettled([
    col.schedulerGrade(current),
    col.schedulerGrade(current),
  ]);
  assert.equal(graded.status, "fulfilled");
  assert.equal(duplicate.status, "rejected");
  assert.match(duplicate.reason.message, /current card changed/);
  const receipt = graded.value;
  assert(receipt);
  assert.equal(receipt.cardId, card.cardId);
  assert.equal(receipt.rating, 4);
  assert.equal(await col.schedulerQueue({ deckId }), null);
  assert.deepEqual(await col.schedulerLog({ entries: [receipt, receipt] }), {
    entries: [receipt],
    canUndo: true,
  });
  const forged = { ...receipt, rating: 1 };
  assert.deepEqual(await col.schedulerLog({ entries: [forged] }), { entries: [], canUndo: false });
  await assert.rejects(col.schedulerUndo({ entry: forged }), /Another collection change/);
  await col.schedulerUndo({ entry: receipt });
  assert.deepEqual(await col.schedulerLog({ entries: [receipt] }), { entries: [], canUndo: false });
  await assert.rejects(col.schedulerGrade(current), /current card changed/);
  const restored = await col.schedulerQueue({ deckId });
  assert(restored);
  assert.equal(restored.cardId, card.cardId);
  assert.notEqual(restored.turn, current.turn);
  const again = await col.schedulerGrade({ ...answer, turn: restored.turn, rating: 1 });
  assert(again);
  const learning = await col.schedulerQueue({ deckId });
  assert(learning);
  await delay(1100);
  assert.equal((await col.schedulerQueue({ deckId }))?.turn, learning.turn);
  const next = await col.schedulerGrade({ ...answer, turn: learning.turn });
  assert(next);
  await col.updateNote(note.id, { fields: { Back: "Jupiter (gas giant)" } });
  assert.deepEqual(await col.schedulerLog({ entries: [again, next] }), {
    entries: [again, next],
    canUndo: false,
  });
  await assert.rejects(col.schedulerUndo({ entry: next }), /Another collection change/);
  await col.close();
  const reopened = await openAnkiCollection(path);
  try {
    assert.deepEqual(await reopened.schedulerDeck(), { id: deckId, name: "Space::Planets" });
    assert.deepEqual(await reopened.schedulerLog({ entries: [again, next] }), {
      entries: [again, next],
      canUndo: false,
    });
    assert.equal((await reopened.getNote(note.id)).fields.Back, "Jupiter (gas giant)");
    await assert.rejects(reopened.schedulerUndo({ entry: next }), /Another collection change/);
    assert.equal(await reopened.schedulerQueue({ deckId }), null);
  } finally {
    await reopened.close();
  }
});

test("changing custom scheduling invalidates an already issued turn", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-node-scheduler-custom-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const col = openCollection(join(dir, "collection.anki2"), { create: true });
  try {
    const note = col.invoke<{ fields: string[] }>(
      "NewNote",
      col.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" }),
    );
    note.fields = ["A", "B"];
    col.invoke("AddNote", { note, deckId: 1 });
    const study = studyScheduler(col);
    const { id: deckId } = study.schedulerDeck();
    const card = study.schedulerQueue({ deckId });
    assert(card);
    col.invoke("SetConfigString", {
      key: "CARD_STATE_CUSTOMIZER",
      value: "states.good.customData = '{}'",
    });
    assert.throws(
      () =>
        study.schedulerGrade({
          deckId,
          cardId: card.cardId,
          turn: card.turn,
          rating: 3,
          elapsedMs: 1234,
        }),
      /current card changed/,
    );
    assert.deepEqual(col.query("SELECT count(*) FROM revlog"), [[0]]);
  } finally {
    col.close();
  }
});
