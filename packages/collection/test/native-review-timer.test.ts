import { testCollection } from "./fixtures/collection.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { studyScheduler } from "@orbit/anki.js/node";
import { presetCommands } from "../src/native/decks/presets.ts";
import { filteredCommands } from "../src/native/decks/filtered.ts";

test("review timer preferences persist and follow the home preset inside a filtered deck", async (t) => {
  let { core, reopen } = await testCollection(t);
  const { ntid } = core.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
  const note = core.invoke<{ fields: string[] }>("NewNote", { ntid });
  note.fields = ["Timer question", "Timer answer"];
  core.invoke("AddNote", { deckId: 1, note });
  const scheduler = studyScheduler(core);
  scheduler.schedulerDeck({ deckId: 1 });
  const queue = () => scheduler.schedulerQueue({ deckId: 1 })!;
  assert.deepEqual(queue().timer, { enabled: false, stopOnAnswer: false, limitSeconds: 60 });
  const api = presetCommands(core);
  for (const showTimer of [false, true])
    for (const stopTimerOnAnswer of [false, true]) {
      const view = api.deckPresets({ deckId: 1 });
      api.saveDeckPreset({
        ticket: view.ticket,
        presetId: view.assigned,
        changes: {
          showTimer,
          stopTimerOnAnswer,
          capAnswerTimeToSecs: 7,
        },
      });
      assert.deepEqual(queue().timer, {
        enabled: showTimer,
        stopOnAnswer: stopTimerOnAnswer,
        limitSeconds: 7,
      });
    }
  const filters = filteredCommands(core);
  const draft = filters.filteredOptions({ deckId: 0 }).draft;
  const { id } = filters.buildFilter({
    ...draft,
    name: "Timed practice",
    terms: [{ search: "deck:Default", limit: 20, order: 0 }],
  });
  scheduler.schedulerDeck({ deckId: id });
  assert.deepEqual(scheduler.schedulerQueue({ deckId: id })!.timer, {
    enabled: true,
    stopOnAnswer: true,
    limitSeconds: 7,
  });
  core = reopen();
  const reopened = studyScheduler(core);
  reopened.schedulerDeck({ deckId: id });
  assert.deepEqual(reopened.schedulerQueue({ deckId: id })!.timer, {
    enabled: true,
    stopOnAnswer: true,
    limitSeconds: 7,
  });
});
