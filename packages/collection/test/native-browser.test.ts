import { testCollection } from "./fixtures/collection.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { chars, line } from "../src/native/browser/records.ts";
import { browserCommands } from "../src/native/browser/index.ts";

test("browser edits resolve exact selections and undo only their own scheduling or tag change", async (t) => {
  const { core } = await testCollection(t, { language: "en-US" });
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
  const { core } = await testCollection(t);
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
  for (const mode of ["cards", "notes"] as const) {
    const filtered = { ...input, query: "Window" };
    const ids = routes.browserMatchIds({ ...filtered, mode, order: {} });
    const last =
      mode === "cards" ? routes.cardGridSource(filtered) : routes.noteGridSource(filtered);
    assert.equal(last.total, 51);
    assert.equal(last.page, 1);
    assert.deepEqual(
      last.rows.map((row) => row.id),
      ids.slice(50),
    );
  }
  const search = { text: "Window", scope: "" };
  const matches = core.invoke<string[]>("OrbitStudy", { action: "search", ...search });
  const cursor = core.invoke<{ token: string; total: number }>("OrbitStudy", {
    action: "openSearch",
    ...search,
  });
  assert.equal(cursor.total, matches.length);
  const page = core.invoke<{ rows: { id: string }[] }>("OrbitStudy", {
    action: "page",
    token: cursor.token,
    offset: 49,
    limit: 10,
  });
  assert.deepEqual(
    page.rows.map((row) => row.id),
    matches.slice(49),
  );
  core.invoke("OrbitStudy", { action: "endSearch", token: cursor.token });
  core.invoke("Undo");
  check();
  assert.equal(routes.cardGridSource({ ...input, query: '"Window 12"' }).total, 1);
  assert.equal(routes.noteGridSource({ ...input, scope: "suspended" }).total, 0);
});

test("inspecting cards leaves scheduling data untouched and matches the latest Card Info entries", async (t) => {
  const { core } = await testCollection(t);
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

test("browser excerpts count whole code points at the cutoff", () => {
  assert.equal(chars("A🌎B" + "x".repeat(100000), 2), "A🌎");
  assert.equal(chars("🌎🌎", 2), "🌎🌎");
  assert.equal(chars("short", 300), "short");
});

test("grid pages share note fields while preserving sibling templates and native text", async (t) => {
  const { core } = await testCollection(t, { language: "en-US" });
  const routes = browserCommands(core);
  const { ntid } = core.invoke<{ ntid: string }>("GetNotetypeIdByName", {
    val: "Basic (and reversed card)",
  });
  const note = core.invoke<{ fields: string[]; tags: string[] }>("NewNote", { ntid });
  const front = "<b>Planet</b> &amp; moon [sound:space.mp3]";
  note.fields = [front, "Earth"];
  note.tags = ["marked::science", "space"];
  core.invoke("AddNote", { note, deckId: 1 });
  const nativeLine = (text: string) =>
    core.invoke<{ val: string }>("HtmlToTextLine", { text, preserveMediaFilenames: true }).val;
  for (const text of [
    front,
    "Earth 🌎",
    "two  spaces",
    "a\nb",
    "\u0085a",
    "\ufeffb",
    "a\rb",
    "a\tb",
  ]) {
    assert.equal(line(core, text), nativeLine(text));
  }
  const input = { query: "", scope: "all", page: 0, includeRetrievability: false } as const;
  const cards = routes
    .cardGridSource({ ...input, includeAnswer: true })
    .rows.sort((a, b) => a.id - b.id);
  assert.deepEqual(
    cards.map((card) => card.noteFld),
    [nativeLine(front), nativeLine(front)],
  );
  assert.notEqual(cards[0].template, cards[1].template);
  assert.match(cards[0].question, /space\.mp3/);
  assert.equal(cards[1].question, "Earth");
  const [row] = routes.noteGridSource({ ...input, includeFaces: true }).rows;
  assert.equal(row.cardCount, 2);
  assert.equal(row.question, cards[0].question);
  assert.equal(row.title, nativeLine(front));
  assert.deepEqual(row.tags, note.tags);
});
