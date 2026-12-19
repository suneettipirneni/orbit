import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openCollection } from "@orbit/anki-core";
import { browserCommands } from "../src/native/browser/index.ts";

test("browser edits resolve exact selections and undo only their own scheduling or tag change", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-native-browser-"));
  const core = openCollection(join(dir, "collection.anki2"), { create: true, language: "en-US" });
  t.after(async () => {
    core.close();
    await rm(dir, { recursive: true, force: true });
  });
  const routes = browserCommands(core);
  const model = core
    .invoke<{ entries: { name: string; id: string }[] }>("GetNotetypeNames")
    .entries.find((entry) => entry.name === "Basic (and reversed card)")!;
  const note = core.invoke<{ fields: string[]; tags: string[] }>("NewNote", { ntid: model.id });
  note.fields = ["Planet", "Earth"];
  note.tags = ["marked::science"];
  const { noteId } = core.invoke<{ noteId: string }>("AddNote", { note, deckId: 1 });
  const ids = core.invoke<{ cids: string[] }>("CardsOfNote", { nid: noteId }).cids.map(Number);
  const tags = () => core.invoke<{ tags: string[] }>("GetNote", { nid: noteId }).tags;
  assert.throws(
    () => routes.changeTags({ cardIds: [ids[0], 1], mode: "add", tags: "partial" }),
    /no longer exist/,
  );
  assert.equal(routes.setNotesMarked({ cardIds: ids, marked: true }).changed, 1);
  const removed = routes.setNotesMarked({ cardIds: ids, marked: false });
  assert.deepEqual(tags(), ["marked::science"]);
  routes.undoTags({ ticket: removed.undoTicket! });
  assert.ok(tags().includes("marked"));
  const schedule = routes.scheduleScope({ cardIds: [ids[0]] });
  routes.changeCards({ action: "bury", cardIds: [ids[0]] });
  const due = { action: "due" as const, days: "0" };
  assert.throws(
    () => routes.scheduleCards({ ticket: schedule.ticket, change: due }),
    /schedules changed/,
  );
  assert.equal(routes.changeCards({ action: "suspend", cardIds: [ids[1]] }).changed, 1);
  assert.equal(routes.changeCards({ action: "unbury", cardIds: ids }).changed, 1);
  assert.deepEqual(routes.browserMatchIds({ query: "", scope: "suspended", mode: "cards" }), [
    ids[1],
  ]);
  const fresh = routes.scheduleScope({ cardIds: [ids[0]] });
  const graded = routes.scheduleCards({ ticket: fresh.ticket, change: due });
  assert.deepEqual(graded, { count: 1, canUndo: true });
  assert.deepEqual(routes.scheduleCards({ ticket: fresh.ticket, change: due }), graded);
  routes.changeCards({ action: "flag", cardIds: [ids[1]], flag: 2 });
  assert.throws(() => routes.undoSchedule({ ticket: fresh.ticket }), /newer undo/);
  const row = routes.cardInfo({ cardId: ids[1] });
  assert.equal(row.question, "Earth");
  assert.equal(row.answer, "Planet");
  assert.equal(row.flag, 2);
});

test("default grid windows match Anki IDs, clamp pages and see changes immediately", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-grid-window-"));
  const core = openCollection(join(dir, "collection.anki2"), { create: true });
  t.after(async () => {
    core.close();
    await rm(dir, { recursive: true, force: true });
  });
  const routes = browserCommands(core);
  const input = { query: " ", scope: "all", page: 100, includeRetrievability: false } as const;
  const { ntid } = core.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
  function check() {
    for (const mode of ["cards", "notes"] as const) {
      const ids = routes.browserMatchIds({ ...input, mode, order: {} });
      for (const page of [0, 1, 100]) {
        const result =
          mode === "cards"
            ? routes.cardGridSource({ ...input, page })
            : routes.noteGridSource({ ...input, page });
        const current = Math.min(page, Math.max(0, Math.ceil(ids.length / 50) - 1));
        assert.equal(result.page, current);
        assert.equal(result.total, ids.length);
        assert.deepEqual(
          result.rows.map((row) => row.id),
          ids.slice(current * 50, current * 50 + 50),
        );
      }
    }
  }
  check();
  for (let i = 0; i < 51; i++) {
    const note = core.invoke<{ fields: string[] }>("NewNote", { ntid });
    note.fields = ["Window " + i, "Answer"];
    core.invoke("AddNote", { note, deckId: 1 });
  }
  check();
  core.invoke("Undo");
  check();
  assert.equal(routes.cardGridSource({ ...input, query: '"Window 12"' }).total, 1);
  assert.equal(routes.noteGridSource({ ...input, scope: "suspended" }).total, 0);
});

test("inspecting cards leaves scheduling data untouched and matches the latest Card Info entries", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-inspector-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  using core = openCollection(join(dir, "collection.anki2"), { create: true });
  const routes = browserCommands(core);
  const { ntid } = core.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
  const note = core.invoke<{ fields: string[] }>("NewNote", { ntid });
  note.fields = ["<b>Planet</b>", "Earth"];
  const { noteId } = core.invoke<{ noteId: string }>("AddNote", { note, deckId: 1 });
  const cardId = Number(core.invoke<{ cids: string[] }>("CardsOfNote", { nid: noteId }).cids[0]);
  assert.equal(routes.cardInspector({ cardId }).logCount, 0);
  core.query("UPDATE cards SET type=2,queue=2,reps=12,lapses=2,ivl=14,data='' WHERE id=?", [
    cardId,
  ]);
  for (let i = 0; i < 12; i++)
    core.query("INSERT INTO revlog VALUES (?,?,-1,?,14,7,2500,?,1)", [
      Date.now() - (12 - i) * 86400000,
      cardId,
      1 + (i % 4),
      3000 + i * 1000,
    ]);
  const before = core.query("SELECT * FROM cards");
  const preview = routes.cardInspector({ cardId });
  assert.deepEqual(core.query("SELECT * FROM cards"), before);
  const full = routes.cardInfo({ cardId });
  assert.deepEqual(core.query("SELECT * FROM cards"), before);
  assert.equal(preview.logCount, 12);
  assert.deepEqual(preview.log, full.log.slice(0, 8));
  for (const key of [
    "fields",
    "question",
    "questionMedia",
    "answerMedia",
    "tags",
    "reviews",
    "intervalDays",
    "lapses",
  ] as const)
    assert.deepEqual(preview[key], full[key]);
});
