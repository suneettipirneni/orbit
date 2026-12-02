import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openCollection } from "@orbit/anki-core";
import { presetCommands } from "../src/native/decks/presets.ts";

test("insertion order saves independently of study order, supports undo and survives reopen", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "orbit-insertion-"));
  const path = join(directory, "collection.anki2");
  let core = openCollection(path, { create: true });
  t.after(async () => {
    core.close();
    await rm(directory, { recursive: true, force: true });
  });
  let api = presetCommands(core);
  const view = () => api.deckPresets({ deckId: 1 });
  const settings = () => {
    const v = view();
    return v.presets.find((p) => p.id === v.assigned)!.settings;
  };
  const initial = settings();
  assert.equal(initial.newCardInsertOrder, "NEW_CARD_INSERT_ORDER_DUE");
  const v = view();
  const input = {
    ticket: v.ticket,
    presetId: v.assigned,
    changes: { newCardInsertOrder: "NEW_CARD_INSERT_ORDER_RANDOM" },
  };
  assert.throws(
    () => api.saveDeckPreset({ ...input, changes: { newCardInsertOrder: "invalid" } }),
    /Check/,
  );
  api.saveDeckPreset(input);
  assert.deepEqual(settings(), { ...initial, newCardInsertOrder: "NEW_CARD_INSERT_ORDER_RANDOM" });
  const undo = core.invoke("GetUndoStatus");
  api.saveDeckPreset(input);
  assert.deepEqual(core.invoke("GetUndoStatus"), undo);
  core.invoke("Undo");
  assert.deepEqual(settings(), initial);
  core.invoke("Redo");
  assert.equal(settings().newCardInsertOrder, "NEW_CARD_INSERT_ORDER_RANDOM");
  core.close();
  core = openCollection(path);
  api = presetCommands(core);
  assert.equal(settings().newCardInsertOrder, "NEW_CARD_INSERT_ORDER_RANDOM");
  const restored = view();
  api.saveDeckPreset({
    ticket: restored.ticket,
    presetId: restored.assigned,
    changes: { newCardInsertOrder: "NEW_CARD_INSERT_ORDER_DUE" },
  });
  const { ntid } = core.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
  const positions: number[] = [];
  for (const title of ["First", "Second", "Third"]) {
    const note = core.invoke<{ fields: string[] }>("NewNote", { ntid });
    note.fields = [title, "Answer"];
    const { noteId } = core.invoke<{ noteId: string }>("AddNote", { deckId: 1, note });
    positions.push(Number(core.query("select due from cards where nid=?", [noteId])[0][0]));
  }
  assert.ok(positions[0] < positions[1] && positions[1] < positions[2]);
});
