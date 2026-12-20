import { testCollection } from "./fixtures/collection.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { limitCommands } from "../src/native/decks/limits.ts";

test("collection limit policies preserve overrides, reject stale edits and support undo", async (t) => {
  const { core } = await testCollection(t);
  const api = limitCommands(core);
  const initial = api.deckLimits({ deckId: 1 });
  const update = {
    ticket: initial.ticket,
    overrides: { ...initial.overrides, deckNew: 12 },
    policy: {
      newCardsIgnoreReviewLimit: !initial.policy.newCardsIgnoreReviewLimit,
      applyAllParentLimits: !initial.policy.applyAllParentLimits,
    },
  };
  api.saveDeckLimits(update);
  const saved = api.deckLimits({ deckId: 1 });
  assert.deepEqual(saved.policy, update.policy);
  assert.equal(saved.overrides.deckNew, 12);
  const undo = core.invoke("GetUndoStatus");
  api.saveDeckLimits(update);
  assert.deepEqual(core.invoke("GetUndoStatus"), undo);
  assert.throws(
    () =>
      api.saveDeckLimits({
        ...update,
        policy: { applyAllParentLimits: initial.policy.applyAllParentLimits },
      }),
    /changed/,
  );
  core.invoke("Undo");
  const restored = api.deckLimits({ deckId: 1 });
  assert.deepEqual(restored.policy, initial.policy);
  assert.deepEqual(restored.overrides, initial.overrides);
});

test("native queue follows review-limit and parent-limit policies across decks and reopen", async (t) => {
  let { core, reopen } = await testCollection(t);
  const deck = core.invoke<{ name: string }>("NewDeck");
  deck.name = "Default::Child";
  const child = Number(core.invoke<{ id: string }>("AddDeck", deck).id);
  const ntid = core
    .invoke<{ entries: { id: string; name: string }[] }>("GetNotetypeNames")
    .entries.find((n) => n.name === "Basic")!.id;
  for (let i = 0; i < 3; i++) {
    const note = core.invoke<{ fields: string[] }>("NewNote", { ntid });
    note.fields = [`Question ${i}`, "Answer"];
    core.invoke("AddNote", { note, deckId: child });
  }
  let api = limitCommands(core);
  const initial = api.deckLimits({ deckId: child });
  api.saveDeckLimits({
    ticket: initial.ticket,
    overrides: { ...initial.overrides, deckReview: 0, deckNew: 3 },
    policy: { newCardsIgnoreReviewLimit: false, applyAllParentLimits: false },
  });
  const count = () => {
    core.invoke("SetCurrentDeck", { did: child });
    return core.invoke<{ newCount: number; cards: unknown[] }>("GetQueuedCards", {
      fetchLimit: 10,
    });
  };
  assert.equal(count().newCount, 0);
  const allow = api.deckLimits({ deckId: child });
  api.saveDeckLimits({
    ticket: allow.ticket,
    overrides: allow.overrides,
    policy: { newCardsIgnoreReviewLimit: true },
  });
  assert.equal(count().newCount, 3);
  const parent = api.deckLimits({ deckId: 1 });
  assert.equal(parent.policy.newCardsIgnoreReviewLimit, true);
  api.saveDeckLimits({ ticket: parent.ticket, overrides: { ...parent.overrides, deckNew: 0 } });
  assert.equal(count().newCount, 3);
  const scope = api.deckLimits({ deckId: 1 });
  const stale = api.deckLimits({ deckId: child });
  api.saveDeckLimits({
    ticket: scope.ticket,
    overrides: scope.overrides,
    policy: { applyAllParentLimits: true },
  });
  assert.equal(count().newCount, 0);
  assert.throws(
    () =>
      api.saveDeckLimits({ ticket: stale.ticket, overrides: { ...stale.overrides, deckNew: 2 } }),
    /changed/,
  );
  core = reopen();
  api = limitCommands(core);
  assert.deepEqual(api.deckLimits({ deckId: child }).policy, {
    newCardsIgnoreReviewLimit: true,
    applyAllParentLimits: true,
  });
  assert.equal(count().newCount, 0);
});
