import { testCollection } from "./fixtures/collection.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { moveBranchCommands } from "../src/native/decks/move-branches.ts";
import { deckNames } from "../src/native/decks/branches.ts";

test("multiple branches move atomically with descendants, collision checks, stale checks and one undo", async (t) => {
  const { core } = await testCollection(t);
  const add = (name: string) => {
    const deck = core.invoke<{ name: string }>("NewDeck");
    deck.name = name;
    return Number(core.invoke<{ id: string }>("AddDeck", deck).id);
  };
  const a = add("A"),
    child = add("A::Child"),
    b = add("B"),
    target = add("Target");
  const api = moveBranchCommands(core);
  const original = deckNames(core);
  assert.throws(() => api.previewMoveDeckBranches({ deckIds: [a, b], parentId: child }), /outside/);
  const calls = t.mock.method(core, "invoke");
  const plan = api.previewMoveDeckBranches({ deckIds: [a, child, b, a], parentId: target });
  const snapshots = () =>
    calls.mock.calls.filter(({ arguments: args }) => args[0] === "GetDeckNames").length;
  assert.equal(snapshots(), 1);
  assert.deepEqual(plan.paths, ["Target::A", "Target::B"]);
  api.moveDeckBranches(plan);
  assert.equal(snapshots(), 2);
  calls.mock.restore();
  assert.equal(deckNames(core).find((d) => d.id === child)?.path, "Target::A::Child");
  assert.equal(deckNames(core).find((d) => d.id === b)?.path, "Target::B");
  const status = core.invoke("GetUndoStatus");
  api.moveDeckBranches(plan);
  assert.deepEqual(core.invoke("GetUndoStatus"), status);
  api.undoMoveDeckBranches(plan);
  assert.deepEqual(deckNames(core), original);
  assert.throws(() => api.moveDeckBranches(plan), /undone/);
  core.invoke("Redo");
  assert.equal(deckNames(core).find((d) => d.id === a)?.path, "Target::A");
  const top = api.previewMoveDeckBranches({ deckIds: [a, b], parentId: null });
  api.moveDeckBranches(top);
  assert.deepEqual(deckNames(core), original);
  const stale = api.previewMoveDeckBranches({ deckIds: [a, b], parentId: target });
  add("Other");
  assert.throws(() => api.moveDeckBranches(stale), /changed/);
  add("Target::A");
  const before = deckNames(core);
  assert.throws(
    () => api.previewMoveDeckBranches({ deckIds: [a, b], parentId: target }),
    /already exists/,
  );
  assert.deepEqual(deckNames(core), before);
});
