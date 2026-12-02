import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openCollection } from "@orbit/anki-core";
import { toggleBrowserCards, changeCards } from "../src/native/browser/card-actions.ts";
import { seedBrowserToggles } from "./fixtures/browser-toggles.ts";

test("browser toggles use current card, expand note siblings, preserve outside cards and undo", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-toggle-"));
  const path = join(dir, "collection.anki2");
  const rows = seedBrowserToggles(path),
    [a, b, c, d, out] = rows;
  const core = openCollection(path);
  t.after(async () => {
    core.close();
    await rm(dir, { recursive: true, force: true });
  });
  const state = () => core.query("select id,queue,flags from cards order by id");
  const flag = (id: number) =>
    Number(core.query("select flags from cards where id=?", [id])[0][0]) & 7;
  const queue = (id: number) =>
    Number(core.query("select queue from cards where id=?", [id])[0][0]);
  changeCards(core, { cardIds: [a.id], action: "flag", flag: 3 });
  changeCards(core, { cardIds: [b.id, out.id], action: "flag", flag: 2 });
  const before = state();
  toggleBrowserCards(core, {
    mode: "cards",
    ids: [a.id, b.id],
    currentId: a.id,
    action: "flag",
    flag: 3,
  });
  assert.equal(flag(a.id), 0);
  assert.equal(flag(b.id), 0);
  assert.equal(flag(out.id), 2);
  core.invoke("Undo");
  assert.deepEqual(state(), before);
  core.invoke("Redo");
  assert.equal(flag(a.id), 0);
  for (let value = 1; value <= 7; value++) {
    toggleBrowserCards(core, {
      mode: "cards",
      ids: [a.id, b.id],
      currentId: a.id,
      action: "flag",
      flag: value,
    });
    assert.equal(flag(a.id), value);
    assert.equal(flag(b.id), value);
  }
  changeCards(core, { cardIds: [a.id], action: "suspend" });
  changeCards(core, { cardIds: [b.id], action: "bury" });
  toggleBrowserCards(core, {
    mode: "cards",
    ids: [a.id, b.id],
    currentId: a.id,
    action: "suspend",
  });
  assert.equal(queue(a.id), 0);
  assert.equal(queue(b.id), 0);
  toggleBrowserCards(core, { mode: "cards", ids: [a.id, b.id], currentId: b.id, action: "bury" });
  assert.equal(queue(a.id), -3);
  assert.equal(queue(b.id), -3);
  changeCards(core, { cardIds: [b.id], action: "suspend" });
  toggleBrowserCards(core, { mode: "cards", ids: [a.id, b.id], currentId: a.id, action: "bury" });
  assert.equal(queue(a.id), 0);
  assert.equal(queue(b.id), 0);
  changeCards(core, { cardIds: [a.id], action: "flag", flag: 4 });
  changeCards(core, { cardIds: [b.id], action: "flag", flag: 5 });
  toggleBrowserCards(core, {
    mode: "notes",
    ids: [a.noteId, c.noteId],
    currentId: a.noteId,
    action: "flag",
    flag: 4,
  });
  for (const card of [a, b, c, d]) assert.equal(flag(card.id), 0);
  assert.equal(flag(out.id), 2);
  toggleBrowserCards(core, {
    mode: "notes",
    ids: [a.noteId, c.noteId],
    currentId: c.noteId,
    action: "suspend",
  });
  for (const card of [a, b, c, d]) assert.equal(queue(card.id), -1);
  assert.equal(queue(out.id), 0);
  const unchanged = state();
  assert.throws(
    () =>
      toggleBrowserCards(core, { mode: "cards", ids: [a.id], currentId: out.id, action: "bury" }),
    /current row/,
  );
  assert.throws(
    () =>
      toggleBrowserCards(core, {
        mode: "notes",
        ids: [a.noteId, 1],
        currentId: a.noteId,
        action: "bury",
      }),
    /no longer exist/,
  );
  assert.deepEqual(state(), unchanged);
});

test("mixed note marks follow the current row, deduplicate siblings and undo", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-mark-toggle-"));
  const path = join(dir, "collection.anki2");
  const [a, b, c, , outside] = seedBrowserToggles(path);
  const core = openCollection(path);
  t.after(async () => {
    core.close();
    await rm(dir, { recursive: true, force: true });
  });
  core.invoke("AddNoteTags", { noteIds: [a.noteId, outside.noteId], tags: "Marked preserve" });
  const tags = () => core.query("select id,tags from notes order by id");
  const before = tags();
  const marked = (id: number) =>
    String(core.query("select tags from notes where id=?", [id])[0][0])
      .toLowerCase()
      .split(/\s+/)
      .includes("marked");
  const result = toggleBrowserCards(core, {
    mode: "cards",
    ids: [a.id, b.id, c.id],
    currentId: b.id,
    action: "mark",
  });
  assert.equal(result.changed, 1);
  assert.equal(marked(a.noteId), false);
  assert.equal(marked(c.noteId), false);
  assert.equal(marked(outside.noteId), true);
  assert.match(
    String(core.query("select tags from notes where id=?", [a.noteId])[0][0]),
    /preserve/,
  );
  core.invoke("Undo");
  assert.deepEqual(tags(), before);
  core.invoke("Redo");
  assert.equal(marked(a.noteId), false);
  core.invoke("Undo");
  // Current unmarked note must mark the mixed selection, irrespective of order.
  toggleBrowserCards(core, {
    mode: "notes",
    ids: [a.noteId, c.noteId],
    currentId: c.noteId,
    action: "mark",
  });
  assert.equal(marked(a.noteId), true);
  assert.equal(marked(c.noteId), true);
  const unchanged = tags();
  assert.throws(
    () =>
      toggleBrowserCards(core, {
        mode: "notes",
        ids: [a.noteId, 1],
        currentId: a.noteId,
        action: "mark",
      }),
    /no longer exist/,
  );
  assert.deepEqual(tags(), unchanged);
});
