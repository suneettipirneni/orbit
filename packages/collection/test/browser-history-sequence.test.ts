import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openCollection } from "@orbit/anki-core";
import { browserActions } from "../src/native/browser/actions.ts";
import { collectionHistory } from "../src/native/history.ts";
import { seedBrowserToggles } from "./fixtures/browser-toggles.ts";

test("browser history restores interleaved operations and rejects stale menu and inline undo", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-browser-history-"));
  const path = join(dir, "collection.anki2");
  const [a, b, c] = seedBrowserToggles(path);
  const core = openCollection(path);
  t.after(async () => {
    core.close();
    await rm(dir, { recursive: true, force: true });
  });
  const actions = browserActions(core);
  let menu: { ticket: string; undo: string | null; redo: string | null };
  const history = collectionHistory(core, (event) => {
    assert.ok(event.startsWith("history "));
    menu = JSON.parse(event.slice(8));
  });
  const snapshot = () => ({
    cards: core.query(
      "select id,nid,did,ord,type,queue,due,ivl,factor,reps,lapses,flags from cards order by id",
    ),
    notes: core.query("select id,flds,tags from notes order by id"),
  });
  const steps = [snapshot()];
  const save = () => {
    steps.push(snapshot());
    assert.equal(history.update(), true);
    assert.ok(menu.undo);
  };
  actions.toggleBrowserCards({
    mode: "cards",
    ids: [a.id, b.id, c.id],
    currentId: a.id,
    action: "mark",
  });
  save();
  const staleMenu = menu!.ticket;
  actions.toggleBrowserCards({
    mode: "notes",
    ids: [a.noteId, c.noteId],
    currentId: c.noteId,
    action: "flag",
    flag: 5,
  });
  save();
  const tagged = actions.changeTags({ cardIds: [a.id, b.id], mode: "add", tags: "exam::week1" });
  assert.ok(tagged.undoTicket);
  save();
  actions.toggleBrowserCards({
    mode: "cards",
    ids: [a.id, c.id],
    currentId: a.id,
    action: "suspend",
  });
  save();
  actions.toggleBrowserCards({
    mode: "notes",
    ids: [a.noteId, c.noteId],
    currentId: a.noteId,
    action: "mark",
  });
  save();
  const end = snapshot();
  assert.throws(() => history.apply({ direction: "undo", ticket: staleMenu }), /history changed/);
  assert.throws(() => actions.undoTags({ ticket: tagged.undoTicket! }), /newer undo step/);
  assert.deepEqual(snapshot(), end);
  const traverse = (direction: "undo" | "redo", index: number) => {
    history.update();
    const ticket = menu.ticket;
    assert.ok(menu[direction]);
    history.apply({ direction, ticket });
    assert.deepEqual(snapshot(), steps[index], `${direction} to step ${index}`);
    assert.equal(history.update(), true);
    assert.throws(() => history.apply({ direction, ticket }), /history changed/);
    assert.deepEqual(snapshot(), steps[index], "Repeated stale command must not mutate");
  };
  for (let index = steps.length - 2; index >= 0; index--) traverse("undo", index);
  for (let index = 1; index < steps.length; index++) traverse("redo", index);
  traverse("undo", steps.length - 2);
  const obsoleteRedo = menu!.ticket;
  actions.toggleBrowserCards({
    mode: "cards",
    ids: [a.id],
    currentId: a.id,
    action: "flag",
    flag: 7,
  });
  history.update();
  assert.equal(menu!.redo, null, "A new edit replaces the redo branch");
  const branched = snapshot();
  assert.throws(
    () => history.apply({ direction: "redo", ticket: obsoleteRedo }),
    /history changed/,
  );
  assert.deepEqual(snapshot(), branched);
});
