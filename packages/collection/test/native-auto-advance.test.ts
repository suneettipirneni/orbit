import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCollection } from "@orbit/anki-core";
import { presetChoices, validPresetValue } from "@orbit/contracts";
import { presetCommands } from "../src/native/decks/presets.ts";

test("native auto-advance preferences preserve fractional durations, actions, undo and reopen", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "orbit-auto-advance-"));
  const path = join(directory, "collection.anki2");
  let core = openCollection(path, { create: true });
  t.after(async () => {
    core.close();
    await rm(directory, { recursive: true, force: true });
  });
  const api = presetCommands(core);
  const current = () => {
    const view = api.deckPresets({ deckId: 1 });
    return view.presets.find((preset) => preset.id === view.assigned)!.settings;
  };
  const defaults = current();
  assert.equal(defaults.secondsToShowQuestion, 0);
  assert.equal(defaults.secondsToShowAnswer, 0);
  assert.equal(defaults.waitForAudio, true);
  assert.equal(defaults.questionAction, "QUESTION_ACTION_SHOW_ANSWER");
  assert.equal(defaults.answerAction, "ANSWER_ACTION_BURY_CARD");
  for (const question of presetChoices.questionAction)
    for (const answer of presetChoices.answerAction) {
      const view = api.deckPresets({ deckId: 1 });
      const changes = {
        secondsToShowQuestion: 1.5,
        secondsToShowAnswer: 2.25,
        waitForAudio: answer.value.endsWith("GOOD"),
        questionAction: question.value,
        answerAction: answer.value,
      };
      const input = { ticket: view.ticket, presetId: view.assigned, changes };
      api.saveDeckPreset(input);
      api.saveDeckPreset(input);
      for (const [key, value] of Object.entries(changes))
        assert.equal(current()[key as keyof typeof changes], value);
    }
  const final = current();
  core.invoke("Undo");
  assert.notDeepEqual(current(), final);
  core.invoke("Redo");
  assert.deepEqual(current(), final);
  core.close();
  core = openCollection(path);
  const reopened = presetCommands(core).deckPresets({ deckId: 1 });
  assert.deepEqual(reopened.presets.find((p) => p.id === reopened.assigned)!.settings, final);
});

test("auto-advance durations and actions reject invalid values", () => {
  for (const key of ["secondsToShowQuestion", "secondsToShowAnswer"]) {
    for (const value of [0, 0.1, 1.5, 9999]) assert.equal(validPresetValue(key, value), true);
    for (const value of [-1, NaN, Infinity, 10000, "1", null])
      assert.equal(validPresetValue(key, value), false);
  }
  assert.equal(validPresetValue("waitForAudio", false), true);
  assert.equal(validPresetValue("waitForAudio", 1), false);
  assert.equal(validPresetValue("questionAction", "QUESTION_ACTION_SHOW_ANSWER"), true);
  assert.equal(validPresetValue("answerAction", "ANSWER_ACTION_ANSWER_EASY"), false);
});

test("review queue exposes auto-advance and burial rejects stale turns without grading", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "orbit-auto-bury-"));
  const core = openCollection(join(directory, "collection.anki2"), { create: true });
  t.after(async () => {
    core.close();
    await rm(directory, { recursive: true, force: true });
  });
  const { studyScheduler } = await import("../../anki-renderer/src/node/study/index.ts");
  const { ntid } = core.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
  for (const front of ["First", "Second"]) {
    const note = core.invoke<{ fields: string[] }>("NewNote", { ntid });
    note.fields = [front, "Answer"];
    core.invoke("AddNote", { deckId: 1, note });
  }
  const api = presetCommands(core),
    view = api.deckPresets({ deckId: 1 });
  api.saveDeckPreset({
    ticket: view.ticket,
    presetId: view.assigned,
    changes: {
      secondsToShowQuestion: 1.5,
      secondsToShowAnswer: 2.25,
      waitForAudio: false,
      answerAction: "ANSWER_ACTION_ANSWER_HARD",
    },
  });
  const study = studyScheduler(core);
  study.schedulerDeck({ deckId: 1 });
  const card = study.schedulerQueue({ deckId: 1 })!;
  assert.deepEqual(card.autoAdvance, {
    questionSeconds: 1.5,
    answerSeconds: 2.25,
    waitForAudio: false,
    questionAction: 0,
    answerAction: 3,
  });
  assert.throws(
    () => study.schedulerBury({ deckId: 1, cardId: card.cardId, turn: "stale" }),
    /changed/,
  );
  study.schedulerBury({ deckId: 1, cardId: card.cardId, turn: card.turn });
  assert.equal(core.query("SELECT queue FROM cards WHERE id = ?", [card.cardId])[0][0], -3);
  assert.equal(core.query("SELECT count(*) FROM revlog")[0][0], 0);
  assert.throws(
    () => study.schedulerBury({ deckId: 1, cardId: card.cardId, turn: card.turn }),
    /changed/,
  );
  assert.notEqual(study.schedulerQueue({ deckId: 1 })!.cardId, card.cardId);
  core.invoke("Undo");
  assert.equal(core.query("SELECT queue FROM cards WHERE id = ?", [card.cardId])[0][0], 0);
});

test("filtered review inherits automatic advance from the card home deck", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "orbit-auto-filter-"));
  const core = openCollection(join(directory, "collection.anki2"), { create: true });
  t.after(async () => {
    core.close();
    await rm(directory, { recursive: true, force: true });
  });
  const { studyScheduler } = await import("../../anki-renderer/src/node/study/index.ts");
  const { filteredCommands } = await import("../src/native/decks/filtered.ts");
  const { ntid } = core.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
  const note = core.invoke<{ fields: string[] }>("NewNote", { ntid });
  note.fields = ["Filtered automatic question", "Answer"];
  core.invoke("AddNote", { deckId: 1, note });
  const api = presetCommands(core),
    view = api.deckPresets({ deckId: 1 });
  api.saveDeckPreset({
    ticket: view.ticket,
    presetId: view.assigned,
    changes: {
      secondsToShowQuestion: 1.25,
      secondsToShowAnswer: 3.5,
      waitForAudio: false,
      answerAction: "ANSWER_ACTION_ANSWER_GOOD",
    },
  });
  const filters = filteredCommands(core);
  const draft = filters.filteredOptions({ deckId: 0 }).draft;
  const { id } = filters.buildFilter({
    ...draft,
    name: "Automatic practice",
    terms: [{ search: "deck:Default", limit: 20, order: 0 }],
  });
  const study = studyScheduler(core);
  study.schedulerDeck({ deckId: id });
  assert.deepEqual(study.schedulerQueue({ deckId: id })!.autoAdvance, {
    questionSeconds: 1.25,
    answerSeconds: 3.5,
    waitForAudio: false,
    questionAction: 0,
    answerAction: 2,
  });
});
