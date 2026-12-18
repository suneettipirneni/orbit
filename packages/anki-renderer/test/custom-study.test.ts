import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCollection } from "@orbit/anki-core";
import { setMidStudyDay } from "./study-clock.ts";
import { studyScheduler } from "../src/node/study/index.ts";

async function fixture(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "orbit-custom-study-"));
  const path = join(dir, "collection.anki2");
  const core = openCollection(path, { create: true });
  t.after(async () => {
    core.close();
    await rm(dir, { recursive: true, force: true });
  });
  setMidStudyDay(core);
  const note = core.invoke<{ fields: string[] }>(
    "NewNote",
    core.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" }),
  );
  note.fields = ["Custom scheduling", "Answer"];
  core.invoke("AddNote", { deckId: 1, note });
  const script = (value: string) =>
    core.invoke("SetConfigString", { key: "CARD_STATE_CUSTOMIZER", value });
  const study = studyScheduler(core);
  study.schedulerDeck({ deckId: 1 });
  return { core, study, script, path };
}

test("queue reads the preset once from the queued card", async (t) => {
  const { core, study } = await fixture(t);
  const invoke = t.mock.method(core, "invoke");
  assert.ok(study.schedulerQueue({ deckId: 1 }));
  const calls = invoke.mock.calls.map((call) => call.arguments[0]);
  assert.ok(!calls.includes("GetCard"));
  for (const method of ["GetDeckLegacy", "GetDeckConfigLegacy", "GetConfigString"])
    assert.equal(calls.filter((name) => name === method).length, 1, method);
});

test("custom intervals and custom data are graded together and survive reopening", async (t) => {
  const { core, study, script, path } = await fixture(t);
  script(`
    if (ctx.deckName !== "Default") throw Error("Missing deck context");
    states.easy.normal.review.scheduledDays = 12;
    customData.easy = { interval: 12, source: "custom" };
  `);
  const card = study.schedulerQueue({ deckId: 1 })!;
  assert.match(card.intervals[3], /12/);
  const entry = study.schedulerGrade({
    deckId: 1,
    cardId: card.cardId,
    turn: card.turn,
    rating: 4,
    elapsedMs: 1200,
  });
  assert.equal(core.query("SELECT ivl FROM cards WHERE id = ?", [card.cardId])[0][0], 12);
  const saved = core.invoke<{ customData: string }>("GetCard", { cid: card.cardId });
  assert.deepEqual(JSON.parse(saved.customData), { interval: 12, source: "custom" });
  assert.throws(
    () =>
      study.schedulerGrade({
        deckId: 1,
        cardId: card.cardId,
        turn: card.turn,
        rating: 4,
        elapsedMs: 1200,
      }),
    /changed/,
  );
  assert.equal(core.query("SELECT count(*) FROM revlog")[0][0], 1);
  assert(entry);
  study.schedulerUndo({ entry });
  assert.equal(core.query("SELECT count(*) FROM revlog")[0][0], 0);
  core.invoke("Redo");
  core.close();
  const reopened = openCollection(path);
  try {
    assert.equal(reopened.query("SELECT ivl FROM cards WHERE id = ?", [card.cardId])[0][0], 12);
    assert.deepEqual(
      JSON.parse(
        reopened.invoke<{ customData: string }>("GetCard", { cid: card.cardId }).customData,
      ),
      { interval: 12, source: "custom" },
    );
  } finally {
    reopened.close();
  }
});

test("random custom results remain stable while the issued turn is refreshed", async (t) => {
  const { study, script } = await fixture(t);
  script("states.easy.normal.review.scheduledDays = 1 + Math.floor(Math.random() * 30000);");
  const card = study.schedulerQueue({ deckId: 1 })!;
  for (let i = 0; i < 20; i++) assert.deepEqual(study.schedulerQueue({ deckId: 1 }), card);
});

test("invalid rules cannot issue a turn or write a review and correction recovers", async (t) => {
  const { core, study, script } = await fixture(t);
  for (const source of [
    'throw Error("invalid rule")',
    'states.easy.normal.review.scheduledDays = "bad"',
    "while(true) {}",
  ]) {
    script(source);
    assert.throws(() => study.schedulerQueue({ deckId: 1 }));
    assert.equal(core.query("SELECT count(*) FROM revlog")[0][0], 0);
  }
  script("states.easy.normal.review.scheduledDays = 9;");
  assert.match(study.schedulerQueue({ deckId: 1 })!.intervals[3], /9/);
});

test("custom learning delay is recorded and custom data carries into the next turn", async (t) => {
  const { core, study, script } = await fixture(t);
  script(`
    states.again.normal.learning.scheduledSecs = 120;
    customData.again.count = (customData.again.count || 0) + 1;
  `);
  const card = study.schedulerQueue({ deckId: 1 })!;
  assert.match(card.intervals[0], /2/);
  study.schedulerGrade({
    deckId: 1,
    cardId: card.cardId,
    turn: card.turn,
    rating: 1,
    elapsedMs: 900,
  });
  assert.equal(core.query("SELECT ivl FROM revlog")[0][0], -120);
  assert.equal(
    JSON.parse(core.invoke<{ customData: string }>("GetCard", { cid: card.cardId }).customData)
      .count,
    1,
  );
  const next = study.schedulerQueue({ deckId: 1 })!;
  assert(next);
  study.schedulerGrade({
    deckId: 1,
    cardId: next.cardId,
    turn: next.turn,
    rating: 1,
    elapsedMs: 900,
  });
  assert.equal(
    JSON.parse(core.invoke<{ customData: string }>("GetCard", { cid: card.cardId }).customData)
      .count,
    2,
  );
});

test("custom rules support filtered rescheduling and preview states", async (t) => {
  const { filteredCommands } = await import("../../collection/src/native/decks/filtered.ts");
  for (const reschedule of [true, false]) {
    const { core, study, script } = await fixture(t);
    const filters = filteredCommands(core);
    const draft = filters.filteredOptions({ deckId: 0 }).draft;
    const { id } = filters.buildFilter({
      ...draft,
      name: "Custom practice",
      reschedule,
      terms: [{ search: "deck:Default", limit: 20, order: 0 }],
    });
    script(
      reschedule
        ? `
      states.easy.normal.review.scheduledDays = 17;
      states.again.filtered.rescheduling.originalState.learning.scheduledSecs = 120;
      customData.easy.mode = "reschedule";
    `
        : `
      states.again.filtered.preview.scheduledSecs = 180;
      customData.again.mode = "preview";
    `,
    );
    study.schedulerDeck({ deckId: id });
    const card = study.schedulerQueue({ deckId: id })!;
    assert.match(card.intervals[reschedule ? 3 : 0], reschedule ? /17/ : /3/);
    study.schedulerGrade({
      deckId: id,
      cardId: card.cardId,
      turn: card.turn,
      rating: reschedule ? 4 : 1,
      elapsedMs: 800,
    });
    const saved = core.invoke<{ customData: string }>("GetCard", { cid: card.cardId });
    assert.equal(JSON.parse(saved.customData).mode, reschedule ? "reschedule" : "preview");
    if (reschedule) assert.equal(core.query("SELECT ivl FROM cards")[0][0], 17);
  }
});

test("custom rules can replace relearning with review and reject conflicting state variants", async (t) => {
  const { core, study, script } = await fixture(t);
  const initial = study.schedulerQueue({ deckId: 1 })!;
  study.schedulerGrade({
    deckId: 1,
    cardId: initial.cardId,
    turn: initial.turn,
    rating: 4,
    elapsedMs: 800,
  });
  core.invoke("SetDueDate", { cardIds: [initial.cardId], days: "0" });
  study.schedulerDeck({ deckId: 1 });
  script(`
    if (!states.again.normal.relearning) throw Error("Expected relearning variant");
    states.again.normal = { review: states.again.normal.relearning.review };
    states.again.normal.review.scheduledDays = 8;
    customData.again.replaced = true;
  `);
  const card = study.schedulerQueue({ deckId: 1 })!;
  assert.match(card.intervals[0], /8/);
  study.schedulerGrade({
    deckId: 1,
    cardId: card.cardId,
    turn: card.turn,
    rating: 1,
    elapsedMs: 800,
  });
  assert.equal(core.query("SELECT ivl FROM cards")[0][0], 8);
  assert.equal(core.query("SELECT type FROM cards")[0][0], 2);
  core.invoke("SetDueDate", { cardIds: [card.cardId], days: "0" });
  study.schedulerDeck({ deckId: 1 });
  script("states.good.normal.learning = { scheduledSecs: 60 };");
  assert.throws(() => study.schedulerQueue({ deckId: 1 }));
  assert.equal(core.query("SELECT count(*) FROM revlog WHERE ease > 0")[0][0], 2);
});

test("browser scheduling turns cannot grade until validated, reject replay and retain custom state", async (t) => {
  const { study, script, core } = await fixture(t);
  script("states.easy.normal.review.scheduledDays = 13; customData.easy.browser = true;");
  const pending = study.schedulerQueue({ deckId: 1, runtime: "browser" })!;
  assert(pending.schedulingProgram);
  assert.deepEqual(study.schedulerQueue({ deckId: 1, runtime: "browser" }), pending);
  const grade = {
    deckId: 1,
    cardId: pending.cardId,
    turn: pending.turn,
    rating: 4,
    elapsedMs: 1200,
  };
  assert.throws(() => study.schedulerGrade(grade), /Wait for custom scheduling/);
  const { runInNewContext } = await import("node:vm");
  // Only trusted fixture code is executed by V8 here; production frame isolation
  // is separate from this native turn acceptance test.
  const states = JSON.parse(
    await runInNewContext(pending.schedulingProgram, {}, { timeout: 1000 }),
  );
  assert.throws(
    () => study.schedulerApplyTransform({ ...grade, turn: "stale", states }),
    /changed/,
  );
  const malformed = structuredClone(states);
  delete malformed.easy;
  assert.throws(() => study.schedulerApplyTransform({ ...grade, states: malformed }), /easy state/);
  assert.throws(() => study.schedulerGrade(grade), /Wait for custom scheduling/);
  const ready = study.schedulerApplyTransform({ ...grade, states });
  assert.match(ready.intervals[3], /13/);
  assert.equal(ready.schedulingProgram, undefined);
  states.easy.normal.review.scheduledDays = 999;
  assert.throws(() => study.schedulerApplyTransform({ ...grade, states }), /no pending/);
  study.schedulerGrade(grade);
  assert.equal(core.query("SELECT ivl FROM cards WHERE id = ?", [pending.cardId])[0][0], 13);
  assert.deepEqual(
    JSON.parse(core.invoke<{ customData: string }>("GetCard", { cid: pending.cardId }).customData),
    { browser: true },
  );
});

test("editing a note invalidates an outstanding browser scheduling result", async (t) => {
  const { study, script, core } = await fixture(t);
  script("customData.easy.browser = true;");
  const pending = study.schedulerQueue({ deckId: 1, runtime: "browser" })!;
  const { runInNewContext } = await import("node:vm");
  const states = JSON.parse(
    await runInNewContext(pending.schedulingProgram!, {}, { timeout: 1000 }),
  );
  const nid = core.query("SELECT nid FROM cards WHERE id = ?", [pending.cardId])[0][0];
  const note = core.invoke<{ fields: string[] }>("GetNote", { nid });
  note.fields[0] = "Changed question";
  core.invoke("UpdateNotes", { notes: [note] });
  assert.throws(
    () =>
      study.schedulerApplyTransform({
        deckId: 1,
        cardId: pending.cardId,
        turn: pending.turn,
        states,
      }),
    /changed/,
  );
  assert.equal(core.query("SELECT count(*) FROM revlog")[0][0], 0);
});
