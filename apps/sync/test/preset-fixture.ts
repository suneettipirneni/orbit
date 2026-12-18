import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { presetCommands } from "../../../packages/collection/src/native/decks/presets.ts";
import { checkReplicas, deckFixture } from "./deck-fixture.ts";

type Peer = Awaited<ReturnType<typeof deckFixture>>["a"];

export async function sharedPreset(t: TestContext) {
  const group = await deckFixture(t);
  const { a, b, c } = group;
  const api = presetCommands(a.db);
  const { ticket, assigned } = api.deckPresets({ deckId: 1 });
  api.saveDeckPreset({ ticket, presetId: assigned, copyName: "Weekends", changes: {} });
  const custom = api.deckPresets({ deckId: 1 }).assigned;
  assert.notEqual(custom, 1);
  await checkReplicas([a, b, c], 0);
  function assign(peer: Peer, deckId: number) {
    const editor = presetCommands(peer.db);
    const { ticket } = editor.deckPresets({ deckId });
    editor.saveDeckPreset({ ticket, presetId: custom, changes: {} });
  }
  function remove(peer: Peer) {
    const editor = presetCommands(peer.db);
    const { ticket } = editor.deckPresets({ deckId: 1 });
    editor.saveDeckPreset({ ticket, presetId: custom, changes: {}, replacementPresetId: 1 });
  }
  return { ...group, custom, assign, remove };
}

// Reading the preset editor can hide a missing reference by falling back
// to Default. Inspect the stored ID first and find the actual preset row.
export function assertLinked(peer: Peer, deckId: number) {
  const deck = peer.db.invoke<{ normal: { configId: string } }>("GetDeck", { did: deckId });
  const id = Number(deck.normal.configId);
  assert.deepEqual(peer.db.query("SELECT id FROM deck_config WHERE id=?", [id]), [[id]]);
  return id;
}
