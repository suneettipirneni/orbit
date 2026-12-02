import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCollection } from "@orbit/anki-core";
import { renderFace } from "../../anki-renderer/src/node/faces/index.ts";
import { presetCommands } from "../src/native/decks/presets.ts";

test("audio presets reach rendered cards, shared decks, undo and persisted private copies", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-audio-presets-"));
  const path = join(dir, "collection.anki2");
  let core = openCollection(path, { create: true });
  t.after(async () => {
    core.close();
    await rm(dir, { recursive: true, force: true });
  });
  const deck = core.invoke<{ name: string }>("NewDeck");
  deck.name = "Listening";
  const deckId = Number(core.invoke<{ id: string }>("AddDeck", deck).id);
  const { ntid } = core.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
  function add(did: number) {
    const note = core.invoke<{ fields: string[] }>("NewNote", { ntid });
    note.fields = ["Question [sound:question.mp3]", "Answer [sound:answer.mp3]"];
    const { noteId } = core.invoke<{ noteId: string }>("AddNote", { deckId: did, note });
    return Number(core.query("SELECT id FROM cards WHERE nid=?", [noteId])[0][0]);
  }
  const first = add(1),
    second = add(deckId);
  let api = presetCommands(core);
  const view = (id = deckId) => api.deckPresets({ deckId: id });
  function save(
    disableAutoplay: boolean,
    skipQuestionWhenReplayingAnswer: boolean,
    copyName?: string,
  ) {
    const v = view();
    return api.saveDeckPreset({
      ticket: v.ticket,
      presetId: v.assigned,
      copyName,
      changes: { disableAutoplay, skipQuestionWhenReplayingAnswer },
    });
  }
  function check(cardId: number, autoplay: boolean, replay: boolean) {
    for (const side of ["question", "answer"] as const) {
      const face = renderFace(core, { cardId, side });
      assert.equal(face.autoplay, autoplay);
      assert.equal(face.replayQuestionOnAnswer, replay);
      assert.equal(face.audio.question.length, 1);
      assert.equal(face.audio.answer.length, side === "answer" ? 1 : 0);
    }
  }
  check(first, true, true);
  for (const disabled of [false, true])
    for (const skip of [false, true]) {
      save(disabled, skip);
      check(first, !disabled, !skip);
      check(second, !disabled, !skip);
    }
  save(false, false, "Manual listening");
  check(first, false, false);
  check(second, true, true);
  core.invoke("Undo");
  check(second, false, false);
  core.invoke("Redo");
  check(second, true, true);
  core.close();
  core = openCollection(path);
  api = presetCommands(core);
  check(first, false, false);
  check(second, true, true);
  const v = view();
  const settings = v.presets.find((preset) => preset.id === v.assigned)!.settings;
  assert.equal(settings.disableAutoplay, false);
  assert.equal(settings.skipQuestionWhenReplayingAnswer, false);
});
