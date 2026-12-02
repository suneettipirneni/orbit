import type { PresetSettings } from "@orbit/contracts";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import test from "node:test";
import { openCollection } from "@orbit/anki-core";
import { presetCommands } from "../src/native/decks/presets.ts";

test("shared edits, private copies and reassignment survive reopen and preserve unrelated configuration", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-presets-"));
  const path = join(dir, "collection.anki2");
  let core = openCollection(path, { create: true });
  t.after(async () => {
    core.close();
    await rm(dir, { recursive: true, force: true });
  });
  const second = core.invoke<{ name: string }>("NewDeck");
  second.name = "Astronomy";
  const deckId = Number(core.invoke<{ id: string }>("AddDeck", second).id);
  let api = presetCommands(core);
  const load = (id: number) => api.deckPresets({ deckId: id });
  const selected = (id: number) => {
    const view = load(id);
    return view.presets.find((p) => p.id === view.assigned)!;
  };
  const initial = selected(1);
  assert.equal(initial.decks, 2);
  const stale = load(1);
  const changes = { learnSteps: [0.5, 12], leechThreshold: 6, buryNew: true };
  const edit = { ticket: load(deckId).ticket, presetId: initial.id, changes };
  api.saveDeckPreset(edit);
  const undo = core.invoke("GetUndoStatus");
  api.saveDeckPreset(edit);
  assert.deepEqual(core.invoke("GetUndoStatus"), undo);
  assert.deepEqual(selected(1).settings.learnSteps, changes.learnSteps);
  assert.throws(() => api.saveDeckPreset({ ...edit, ticket: stale.ticket }), /changed/);
  const copy = {
    ticket: load(deckId).ticket,
    presetId: initial.id,
    copyName: "Exam week",
    changes: { maximumReviewInterval: 42 },
  };
  assert.throws(() => api.saveDeckPreset({ ...copy, copyName: initial.name }), /already exists/);
  assert.throws(() => api.saveDeckPreset({ ...copy, changes: { learnSteps: [-1] } }), /Check/);
  api.saveDeckPreset(copy);
  api.saveDeckPreset(copy);
  assert.equal(selected(deckId).name, "Exam week");
  assert.equal(selected(deckId).decks, 1);
  assert.equal(selected(1).name, initial.name);
  assert.equal(selected(1).settings.maximumReviewInterval, initial.settings.maximumReviewInterval);
  core.close();
  core = openCollection(path);
  api = presetCommands(core);
  const persisted = selected(deckId);
  assert.deepEqual(persisted.settings, { ...initial.settings, ...changes, ...copy.changes });
  api.saveDeckPreset({ ticket: load(1).ticket, presetId: persisted.id, changes: {} });
  assert.equal(selected(1).id, persisted.id);
  core.invoke("Undo");
  assert.equal(selected(1).id, initial.id);
});

test("FSRS mode is collection-wide; retention follows preset and deck scope, undo and retry", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-fsrs-options-"));
  const core = openCollection(join(dir, "collection.anki2"), { create: true });
  t.after(async () => {
    core.close();
    await rm(dir, { recursive: true, force: true });
  });
  const deck = core.invoke<{ name: string }>("NewDeck");
  deck.name = "Sibling deck";
  const sibling = Number(core.invoke<{ id: string }>("AddDeck", deck).id);
  const api = presetCommands(core);
  const view = (deckId = 1) => api.deckPresets({ deckId });
  const payload = (deckId = 1) => {
    const v = view(deckId);
    return { ticket: v.ticket, presetId: v.assigned, changes: {} };
  };
  const original = payload();
  assert.equal(view().fsrs, false);
  assert.throws(() => api.saveDeckPreset({ ...original, retentionPercent: 85 }), /Enable FSRS/);
  assert.throws(
    () => api.saveDeckPreset({ ...original, fsrs: true, deckRetentionPercent: 101 }),
    /Check/,
  );
  const enable = { ...original, fsrs: true, retentionPercent: 89.5, deckRetentionPercent: 96 };
  api.saveDeckPreset(enable);
  api.saveDeckPreset(enable);
  assert.equal(view(sibling).fsrs, true);
  assert.equal(view().deckRetentionPercent, 96);
  assert.equal(view(sibling).deckRetentionPercent, null);
  assert.equal(view(sibling).presets[0].retentionPercent, 89.5);
  const stale = payload();
  api.saveDeckPreset({ ...payload(), deckRetentionPercent: 94 });
  assert.throws(() => api.saveDeckPreset({ ...stale, deckRetentionPercent: null }), /changed/);
  api.saveDeckPreset({ ...payload(), deckRetentionPercent: null });
  assert.equal(view().deckRetentionPercent, null);
  core.invoke("Undo");
  assert.equal(view().deckRetentionPercent, 94);
  api.saveDeckPreset({ ...payload(), fsrs: false });
  assert.equal(view(sibling).fsrs, false);
  assert.equal(view().deckRetentionPercent, 94);
  assert.throws(() => api.saveDeckPreset(enable), /changed/);
});

test("SM-2 multipliers change the next grading choices and starting ease", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-classic-intervals-"));
  const core = openCollection(join(dir, "collection.anki2"), { create: true });
  t.after(async () => {
    core.close();
    await rm(dir, { recursive: true, force: true });
  });
  const ntid = core.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" }).ntid;
  const note = core.invoke<{ fields: string[] }>("NewNote", { ntid });
  note.fields = ["Star", "Sun"];
  const { noteId } = core.invoke<{ noteId: string }>("AddNote", { note, deckId: 1 });
  const {
    cids: [cid],
  } = core.invoke<{ cids: string[] }>("CardsOfNote", { nid: noteId });
  type Review = { scheduledDays: number; easeFactor: number };
  const choices = () =>
    core.invoke<{
      again: { normal: { relearning: { review: Review } } };
      easy: { normal: { review: Review } };
      hard: { normal: { review: Review } };
      good: { normal: { review: Review } };
    }>("GetSchedulingStates", { cid });
  const api = presetCommands(core);
  const save = (changes: Partial<PresetSettings>) => {
    const { ticket, assigned: presetId } = api.deckPresets({ deckId: 1 });
    return api.saveDeckPreset({ ticket, presetId, changes });
  };
  for (const invalid of [
    { initialEase: 1.3 },
    { easyMultiplier: 0.99 },
    { hardMultiplier: 1.31 },
    { intervalMultiplier: 2.01 },
    { lapseMultiplier: -0.01 },
  ]) {
    assert.throws(() => save(invalid), /Check the preset settings/);
  }
  assert.equal(choices().easy.normal.review.easeFactor, 2.5);
  save({ initialEase: 3.25 });
  assert.equal(choices().easy.normal.review.easeFactor, 3.25);
  core.query("UPDATE cards SET type=2,queue=2,ivl=100,due=0,factor=2500,reps=4 WHERE id=?", [
    Number(cid),
  ]);
  const baseline = choices();
  save({ easyMultiplier: 3 });
  assert.ok(choices().easy.normal.review.scheduledDays > baseline.easy.normal.review.scheduledDays);
  save({ hardMultiplier: 0.75 });
  assert.ok(choices().hard.normal.review.scheduledDays < baseline.hard.normal.review.scheduledDays);
  save({ intervalMultiplier: 1.5 });
  assert.ok(choices().good.normal.review.scheduledDays > baseline.good.normal.review.scheduledDays);
  save({ lapseMultiplier: 0.4 });
  assert.ok(
    choices().again.normal.relearning.review.scheduledDays >
      baseline.again.normal.relearning.review.scheduledDays,
  );
  assert.deepEqual(core.query("SELECT due,ivl,factor,reps FROM cards WHERE id=?", [Number(cid)]), [
    [0, 100, 2500, 4],
  ]);
});

test("training scope validates dates and searches, persists, and undoes without touching history", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-training-scope-"));
  const path = join(dir, "collection.anki2");
  let core = openCollection(path, { create: true });
  t.after(async () => {
    core.close();
    await rm(dir, { recursive: true, force: true });
  });
  let api = presetCommands(core);
  const view = () => api.deckPresets({ deckId: 1 });
  const input = () => {
    const v = view();
    return { ticket: v.ticket, presetId: v.assigned, changes: {} };
  };
  const settings = () => {
    const v = view();
    return v.presets.find((p) => p.id === v.assigned)!.settings;
  };
  const before = settings();
  const history = core.query("SELECT * FROM revlog");
  for (const date of ["2026-02-29", "2024-02-30", "2026-13-01", "tomorrow", "2026-2-1"])
    assert.throws(
      () => api.saveDeckPreset({ ...input(), changes: { ignoreRevlogsBeforeDate: date } }),
      /Check/,
    );
  assert.throws(() => api.saveDeckPreset({ ...input(), changes: { paramSearch: "(" } }));
  assert.deepEqual(settings(), before);
  const changes = { paramSearch: "tag:exam -is:suspended", ignoreRevlogsBeforeDate: "2024-02-29" };
  api.saveDeckPreset({ ...input(), changes });
  assert.equal(settings().paramSearch, changes.paramSearch);
  assert.equal(settings().ignoreRevlogsBeforeDate, changes.ignoreRevlogsBeforeDate);
  core.invoke("Undo");
  assert.deepEqual(settings(), before);
  api.saveDeckPreset({ ...input(), changes });
  core.close();
  core = openCollection(path);
  api = presetCommands(core);
  assert.equal(settings().paramSearch, changes.paramSearch);
  assert.equal(settings().ignoreRevlogsBeforeDate, changes.ignoreRevlogsBeforeDate);
  assert.deepEqual(core.query("SELECT * FROM revlog"), history);
  api.saveDeckPreset({ ...input(), changes: { paramSearch: "", ignoreRevlogsBeforeDate: "" } });
  assert.deepEqual(settings(), before);
});

test("easy days preserve weekday order, shared preset scope, undo, and existing due dates", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-easy-days-"));
  const path = join(dir, "collection.anki2");
  let core = openCollection(path, { create: true });
  t.after(async () => {
    core.close();
    await rm(dir, { recursive: true, force: true });
  });
  const ntid = core
    .invoke<{ entries: { id: string; name: string }[] }>("GetNotetypeNames")
    .entries.find((n) => n.name === "Basic")!.id;
  const note = core.invoke<{ fields: string[] }>("NewNote", { ntid });
  note.fields = ["Existing schedule", "Preserved"];
  core.invoke("AddNote", { note, deckId: 1 });
  const deck = core.invoke<{ name: string }>("NewDeck");
  deck.name = "Shared preset";
  const sibling = Number(core.invoke<{ id: string }>("AddDeck", deck).id);
  let api = presetCommands(core);
  const view = (deckId = 1) => api.deckPresets({ deckId });
  const settings = (deckId = 1) => {
    const v = view(deckId);
    return v.presets.find((p) => p.id === v.assigned)!.settings;
  };
  const save = (values: number[]) => {
    const v = view();
    api.saveDeckPreset({
      ticket: v.ticket,
      presetId: v.assigned,
      changes: { easyDaysPercentages: values },
    });
  };
  const before = settings();
  const cards = core.query("SELECT * FROM cards");
  for (const values of [
    [],
    [1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, NaN],
    [1, 1, 1, 1, 1, 1, -1],
    [1, 1, 1, 1, 1, 1, 1.1],
  ])
    assert.throws(() => save(values), /Check/);
  const values = [1, 0.5, 0.75, 1, 1, 0.5, 0];
  save(values);
  assert.deepEqual(settings().easyDaysPercentages, values);
  assert.deepEqual(settings(sibling).easyDaysPercentages, values);
  assert.deepEqual(core.query("SELECT * FROM cards"), cards);
  core.invoke("Undo");
  assert.deepEqual(settings(), before);
  save(values);
  core.close();
  core = openCollection(path);
  api = presetCommands(core);
  assert.deepEqual(settings().easyDaysPercentages, values);
  assert.deepEqual(core.query("SELECT * FROM cards"), cards);
  save(Array(7).fill(0.5));
  assert.deepEqual(settings().easyDaysPercentages, Array(7).fill(0.5));
});

test("renaming keeps preset identity and shared assignments, rejects collisions, and supports retry and undo", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-preset-rename-"));
  const path = join(dir, "collection.anki2");
  let core = openCollection(path, { create: true });
  t.after(async () => {
    core.close();
    await rm(dir, { recursive: true, force: true });
  });
  const deck = core.invoke<{ name: string }>("NewDeck");
  deck.name = "Sibling";
  const sibling = Number(core.invoke<{ id: string }>("AddDeck", deck).id);
  let api = presetCommands(core);
  const view = (deckId = 1) => api.deckPresets({ deckId });
  const selected = (deckId = 1) => {
    const v = view(deckId);
    return v.presets.find((p) => p.id === v.assigned)!;
  };
  const initial = selected();
  const v = view();
  const rename = { ticket: v.ticket, presetId: v.assigned, changes: {}, rename: "Core learning" };
  for (const invalid of ["", "  ", "Bad\nname"])
    assert.throws(() => api.saveDeckPreset({ ...rename, rename: invalid }), /Check/);
  assert.throws(() => api.saveDeckPreset({ ...rename, copyName: "Other" }), /Check/);
  api.saveDeckPreset(rename);
  const undo = core.invoke("GetUndoStatus");
  api.saveDeckPreset(rename);
  assert.deepEqual(core.invoke("GetUndoStatus"), undo);
  assert.equal(selected().id, initial.id);
  assert.equal(selected(sibling).name, "Core learning");
  assert.deepEqual(selected().settings, initial.settings);
  core.invoke("Undo");
  assert.deepEqual(selected(), initial);
  const fresh = view();
  api.saveDeckPreset({ ...rename, ticket: fresh.ticket });
  const copy = view(sibling);
  api.saveDeckPreset({
    ticket: copy.ticket,
    presetId: copy.assigned,
    copyName: "Other",
    changes: {},
  });
  const current = view();
  assert.throws(
    () => api.saveDeckPreset({ ...rename, ticket: current.ticket, rename: "OTHER" }),
    /already exists/,
  );
  core.close();
  core = openCollection(path);
  api = presetCommands(core);
  assert.equal(selected().name, "Core learning");
  assert.equal(selected().id, initial.id);
  assert.equal(selected(sibling).name, "Other");
});
