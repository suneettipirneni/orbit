import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCollection } from "@orbit/anki-core";
import { studyScheduler } from "../../anki-renderer/src/node/study/index.ts";
import { presetCommands } from "../src/native/decks/presets.ts";

test("answer time limit validates and caps actual native revlog durations without ending study early", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-answer-time-"));
  const path = join(dir, "collection.anki2");
  let core = openCollection(path, { create: true });
  t.after(async () => {
    core.close();
    await rm(dir, { recursive: true, force: true });
  });
  const { ntid } = core.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
  for (const title of ["One", "Two"]) {
    const note = core.invoke<{ fields: string[] }>("NewNote", { ntid });
    note.fields = [title, "Answer"];
    core.invoke("AddNote", { deckId: 1, note });
  }
  const presets = presetCommands(core);
  const view = presets.deckPresets({ deckId: 1 });
  const edit = {
    ticket: view.ticket,
    presetId: view.assigned,
    changes: { capAnswerTimeToSecs: 10 },
  };
  for (const invalid of [0, -1, 7201, 2.5])
    assert.throws(
      () => presets.saveDeckPreset({ ...edit, changes: { capAnswerTimeToSecs: invalid } }),
      /Check/,
    );
  presets.saveDeckPreset(edit);
  const scheduler = studyScheduler(core);
  scheduler.schedulerDeck({ deckId: 1 });
  for (const [elapsedMs, expected] of [
    [2345, 2345],
    [120000, 10000],
  ]) {
    const card = scheduler.schedulerQueue({ deckId: 1 });
    assert.ok(card);
    scheduler.schedulerGrade({
      deckId: 1,
      cardId: card.cardId,
      turn: card.turn,
      rating: 4,
      elapsedMs,
    });
    assert.equal(
      Number(
        core.query("SELECT time FROM revlog WHERE cid=? ORDER BY id DESC LIMIT 1", [
          card.cardId,
        ])[0][0],
      ),
      expected,
    );
  }
  core.close();
  core = openCollection(path);
  const reopened = presetCommands(core).deckPresets({ deckId: 1 });
  assert.equal(
    reopened.presets.find((p) => p.id === reopened.assigned)!.settings.capAnswerTimeToSecs,
    10,
  );
});
