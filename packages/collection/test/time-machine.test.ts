import { appendEvents, prepareTimeline, unpack } from "../src/native/timeline-log.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { openCollection } from "@orbit/anki-core";
import { seedBrowserToggles } from "./fixtures/browser-toggles.ts";
import { studySetStore } from "../src/native/study-sets.ts";
import { browserCommands } from "../src/native/browser/index.ts";
import type { Comparison } from "@orbit/contracts";

test("Time Machine preserves endpoints, reversals, siblings, and separated profile history", (t) => {
  const path = join(mkdtempSync(join(tmpdir(), "time-machine-")), "collection.anki2");
  const [a, b] = seedBrowserToggles(path);
  const core = openCollection(path);
  const collectionId = "tm";
  const store = studySetStore(core, "Me", collectionId);
  t.after(() => {
    store.close();
    core.close();
    rmSync(join(path, ".."), { recursive: true, force: true });
  });
  const db = new DatabaseSync(
    path + "." + core.query("select crt from col")[0][0] + ".study.sqlite",
  );
  const [[guid]] = core.query("select guid from notes where id=?", [a.noteId]);
  const initial = Date.now() - 3000;
  db.exec("CREATE TABLE activity(guid,ord,time,PRIMARY KEY(guid,ord))");
  db.prepare("INSERT INTO activity VALUES(?,?,?)").run(String(guid), b.ord, initial);
  db.close();
  const api = store.routes;
  const tracked = store.tracked("Browser");
  const browser = browserCommands(tracked);
  const compare = (options: Partial<Comparison> = {}) =>
    api.compareTime({
      collectionId,
      mode: "changes",
      category: "All",
      page: 0,
      query: "",
      from: initial + 1,
      to: Date.now(),
      ...options,
    });
  assert.equal(compare({ from: initial, to: initial }).counts.Unsuspended, 1);
  assert.equal(compare().total, 0);
  const ids = [a.id];
  const act = (action: "suspend" | "unsuspend") => browser.changeCards({ cardIds: ids, action });
  act("suspend");
  act("suspend");
  assert.equal(compare().counts.Suspended, 1);
  act("unsuspend");
  assert.equal(compare().total, 0);
  assert.equal(compare({ mode: "events" }).total, 2);
  tracked.invoke("Undo");
  assert.equal(compare().rows[0].steps, 3);
  assert.equal(compare().rows[0].origin, "Undo");
  const state = compare().rows[0];
  const history = { collectionId, ref: state.ref, from: initial + 1, to: Date.now(), page: 0 };
  assert.deepEqual(
    api.changeHistory({ ...history, field: state.field }).map((e) => [e.origin, e.before, e.after]),
    [
      ["Browser", "Active", "Suspended"],
      ["Browser", "Suspended", "Active"],
      ["Undo", "Active", "Suspended"],
    ],
  );
  assert.throws(() => api.changeHistory({ ...history, collectionId: "other" }));
  assert.throws(() => api.changeHistory({ ...history, page: -1 }));
  tracked.invoke("Redo");
  assert.equal(compare().total, 0);
  assert.equal(compare({ mode: "events", category: "Unsuspended" }).total, 2);
  browser.changeCards({ cardIds: ids, action: "flag", flag: 3 });
  browser.changeCards({ cardIds: ids, action: "flag", flag: 4 });
  assert.equal(compare().rows[0].before, "None");
  assert.equal(compare().rows[0].after, "Blue");
  browser.changeTags({ cardIds: ids, tags: "renal", mode: "add" });
  assert.equal(compare({ query: "renal" }).counts.Tags, 2);
  const filtered = compare({
    condition: {
      join: "all",
      items: [
        { query: "tag:renal flag:4" },
        { field: "steps", op: "gt", value: "1" },
        { field: "before", op: "is", value: "None" },
      ],
    },
  });
  assert.equal(filtered.total, 1);
  assert.deepEqual(filtered.ids, ids);
  assert.equal(filtered.rows[0].cardSteps, 7);
  const range = { ...history, to: Date.now() };
  assert.deepEqual(
    api.changeHistory({ ...range, field: "Flag" }).map((row) => row.after),
    ["Green", "Blue"],
  );
  assert.deepEqual(
    [...api.changeHistory(range), ...api.changeHistory({ ...range, page: 1 })].map(
      (row) => row.field,
    ),
    ["State", "State", "State", "State", "Flag", "Flag", "Tags"],
  );
  assert.equal(api.changeHistory({ ...range, ref: { ...range.ref, card_ord: b.ord } }).length, 1);
  assert.throws(() => compare({ condition: { field: "steps", value: "NaN", op: "gt" } }));
  const editor = store.tracked("Editor");
  const note = core.invoke<{ fields: string[] }>("GetNote", { nid: a.noteId });
  note.fields[0] = "Edited";
  editor.invoke("UpdateNotes", { notes: [note] });
  assert.equal(compare({ category: "Fields" }).rows[0].before, "Alpha");
  const id = api.editStudySet({ action: "create", name: "Exam", collectionId, ids })!;
  assert.equal(compare({ category: "Study sets" }).total, 2);
  const scoped = compare({ setId: id });
  assert.equal(scoped.counts.Tags, 1);
  assert.deepEqual(scoped.ids, ids);
  assert.equal(
    api.timeMachine({ setId: id }).activity.reduce((sum, a) => sum + a.count, 0),
    scoped.events,
  );
  api.editStudySet({ action: "add", collectionId, id, ids: [b.id] });
  assert.equal(compare({ setId: id }).counts.Tags, 2);
  api.editStudySet({ action: "remove", collectionId, id, ids: [b.id] });
  assert.equal(compare({ setId: id }).counts.Tags, 1);
  assert.equal(
    api.changeHistory({
      ...range,
      ref: { ...range.ref, card_ord: b.ord },
      setId: id,
      field: "Tags",
    }).length,
    0,
  );
  assert.equal(compare({ setId: id, mode: "events" }).counts["Study sets"], 4);
  api.editStudySet({ action: "rename", collectionId, id, name: "Renamed" });
  assert.equal(compare({ setId: id }).rows.find((r) => r.field === "Set name")?.after, "Renamed");
  api.editStudySet({ action: "delete", id, collectionId });
  assert.throws(() => compare({ setId: id }), /no longer available/);
  assert.equal(compare({ category: "Study sets" }).total, 0);
  editor.invoke("RemoveNotes", { noteIds: [a.noteId] });
  assert.equal(compare({ category: "Deleted" }).total, 2);
  assert.deepEqual(compare().ids, []);
  assert.equal(compare({ condition: { query: "tag:renal" } }).total, 0);
  assert.equal(compare({ condition: { field: "kind", op: "is", value: "Deleted" } }).total, 2);
  assert.equal(api.changeHistory({ ...range, field: "Flag" }).length, 2);
  editor.invoke("Undo");
  assert.equal(compare({ category: "Deleted" }).total, 0);
  assert.deepEqual(compare({ category: "Flag" }).ids, ids);
  assert.throws(() => compare({ from: Date.now() + 50000 }));
  assert.throws(() => compare({ collectionId: "other" }));
  assert.throws(() => api.clearTimeMachine({ collectionId: "other" }));
  assert.equal(api.timeMachine().warning, undefined);
  api.clearTimeMachine({ collectionId });
  assert.equal(compare({ mode: "events", from: initial }).total, 0);
  assert.equal(api.timeMachine().activity.length, 0);
});

test("compact timeline migrates endpoints and shares payloads until the final reference expires", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`CREATE TABLE timeline(seq INTEGER PRIMARY KEY,time INTEGER,guid TEXT,ord INTEGER,field TEXT,prior TEXT,current TEXT,origin TEXT,session TEXT,step INTEGER,manual INTEGER);
    CREATE INDEX timeline_time ON timeline(time);
    CREATE INDEX timeline_step ON timeline(session,step);
    INSERT INTO timeline VALUES(1,9,'s',0,'State','Suspended','Active','Browser','prior',12,1),
      (2,9,'s',1,'State','Suspended','Active','Browser','prior',12,1);`);
    prepareTimeline(db);
    prepareTimeline(db);
    const count = (table: string) => db.prepare("SELECT count(*) AS n FROM " + table).get()?.n;
    assert.equal(count("timeline"), 2);
    assert.equal(count("timeline_diffs"), 1);
    assert.equal(count("timeline_undo"), 0);
    assert.equal(count("timeline WHERE manual=1"), 2);
    db.exec("DELETE FROM timeline WHERE ord=0");
    assert.equal(count("timeline_diffs"), 1);
    const before = "a long field · ".repeat(18);
    const after = before + "π";
    appendEvents(
      db,
      [
        {
          time: 10,
          note_guid: "s",
          card_ord: 0,
          field: "Field · Front",
          before,
          after,
          origin: "Editor",
        },
      ],
      11,
    );
    const payload = db.prepare("SELECT payload FROM timeline_log WHERE time=10").get()?.payload;
    assert.ok(payload instanceof Uint8Array && payload.byteLength < Buffer.byteLength(before));
    assert.deepEqual(unpack(payload), [before, after]);
    assert.equal(count("timeline_undo"), 1);
    db.exec("DELETE FROM timeline");
    assert.equal(count("timeline_diffs"), 0);
    assert.equal(count("timeline_undo"), 0);
  } finally {
    db.close();
  }
});
