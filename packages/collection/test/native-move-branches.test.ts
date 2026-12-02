import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openCollection } from "@orbit/anki-core";
import { moveBranchCommands } from "../src/native/decks/move-branches.ts";
import { deckNames } from "../src/native/decks/branches.ts";

test("multiple branches move atomically with descendants, collision checks, stale checks and one undo", async () => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-branches-"));
  using core = openCollection(join(dir, "collection.anki2"), { create: true });
  try {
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
    assert.throws(
      () => api.previewMoveDeckBranches({ deckIds: [a, b], parentId: child }),
      /outside/,
    );
    const plan = api.previewMoveDeckBranches({ deckIds: [a, child, b, a], parentId: target });
    assert.deepEqual(plan.paths, ["Target::A", "Target::B"]);
    api.moveDeckBranches(plan);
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
  } finally {
    core.close();
    await rm(dir, { recursive: true, force: true });
  }
});
