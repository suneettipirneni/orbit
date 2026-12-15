import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCollection } from "@orbit/anki-core";
import { parsePatch, writePatch, patchExtension } from "@orbit/contracts";
import { studySetStore } from "../src/native/study-sets.ts";
import { browserCommands } from "../src/native/browser/index.ts";
import { seedBrowserToggles } from "./fixtures/browser-toggles.ts";

test("Share Tools v1 keeps card ordinals and excludes personal data", () => {
  const row = { note_guid: "Ab!/", card_ord: 1, suspended: true };
  const text = JSON.stringify({
    version: 1,
    format: "anki-share-tools/ankipatch",
    cards: [row, row],
  });
  assert.deepEqual(parsePatch(text), [row]);
  assert.equal(parsePatch(writePatch([row]))[0].suspended, false);
  assert.deepEqual(parsePatch(writePatch([row], true)), [row]);
  assert.match("Lecture.antipatch", patchExtension);
  for (const cards of [
    [],
    [row, { ...row, suspended: false }],
    [{ ...row, card_ord: -1 }],
    [{ ...row, suspended: 0 }],
    Array(50001).fill(row),
  ])
    assert.throws(() => parsePatch(JSON.stringify({ ...JSON.parse(text), cards })));
  assert.throws(() => parsePatch(text.replace('"version":1', '"version":2')));
});
test("Study sets are local, exact, persistent and independent of the schedule", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "orbit-sets-")),
    path = join(dir, "collection.anki2"),
    [a, b, c] = seedBrowserToggles(path),
    core = openCollection(path);
  let store = studySetStore(core, "profile", "abc");
  t.after(() => {
    store.close();
    core.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const collectionId = "abc",
    api = store.routes,
    browser = browserCommands(store.tracked("Browser"));
  const id = api.editStudySet({ collectionId, action: "create", name: "Renal", ids: [b.id] })!;
  api.editStudySet({ collectionId, action: "add", id, ids: [b.id, c.id] });
  api.editStudySet({ collectionId, action: "remove", id, ids: [c.id] });
  assert.deepEqual(api.studySetCards({ collectionId, id }).ids, [b.id]);
  assert.throws(() => api.editStudySet({ action: "delete", id, collectionId: "wrong" }));
  const recent = () => api.studySetCards({ collectionId, id: "recent" }).ids;
  browser.changeCards({ cardIds: [a.id, b.id], action: "suspend" });
  browser.toggleBrowserCards({ mode: "cards", action: "suspend", ids: [b.id], currentId: b.id });
  assert.deepEqual(recent(), [b.id]);
  core.invoke("Undo");
  assert.deepEqual(recent(), []);
  core.invoke("Redo");
  assert.deepEqual(recent(), [b.id]);
  const state = () => core.query("select id,queue,due,ivl,reps from cards order by id");
  const before = state();
  const patch = api.createStudyPatch({ collectionId, ids: [a.id, b.id, c.id], exact: true });
  const cards = parsePatch(patch.text);
  assert.ok(!patch.text.includes("Alpha"));
  const rows = cards.map((row, i) => ({
    ...row,
    suspended: i === 2 ? row.suspended : !row.suspended,
  }));
  const text = writePatch([...rows, { note_guid: "missing", card_ord: 0, suspended: false }], true);
  const open = () => {
    api.queueStudyPatch({ collectionId, text, name: "Lecture" });
    return api.studyPatchPreview()!;
  };
  const view = open();
  assert.deepEqual(
    view.rows.map((r) => r.status),
    ["unsuspend", "suspend", "same", "missing"],
  );
  assert.throws(() =>
    api.decideStudyPatch({ action: "apply", token: view.token, ids: [c.id], keepAs: "Invalid" }),
  );
  const apply = () =>
    api.decideStudyPatch({
      action: "apply",
      token: view.token,
      ids: [a.id, b.id],
      keepAs: "Saved with changes",
    });
  // Local profiles keep sets in a private sidecar. If scheduling fails,
  // the name must be available for retry and no replica should be created.
  const original = api.studySets().sets;
  core.query(`CREATE TEMP TRIGGER fail_patch BEFORE UPDATE ON cards
    BEGIN SELECT RAISE(ABORT,'save failed'); END`);
  assert.throws(apply, /save failed/);
  core.query("DROP TRIGGER fail_patch");
  assert.deepEqual(state(), before);
  assert.deepEqual(api.studySets().sets, original);
  assert.deepEqual(core.query("SELECT 1 FROM sqlite_schema WHERE name='orbit_stream'"), []);
  assert.equal(apply(), 2);
  assert.deepEqual(recent(), []);
  assert.deepEqual(
    open().rows.map((r) => r.status),
    ["same", "same", "same", "missing"],
  );
  core.invoke("Undo");
  assert.deepEqual(state(), before);
  assert.throws(
    () =>
      api.decideStudyPatch({ token: api.studyPatchPreview()!.token, action: "apply", ids: [a.id] }),
    /changed/,
  );
  api.decideStudyPatch({ token: api.studyPatchPreview()!.token, action: "save", name: "Incoming" });
  assert.deepEqual(state(), before);
  store.close();
  store = studySetStore(core, "profile", "new");
  const sets = store.routes.studySets().sets;
  assert.equal(sets.length, 3);
  assert.ok(sets.some((s) => s.name === "Saved with changes"));
  assert.equal(store.routes.studySetCards({ collectionId: "new", id: sets[0].id }).missing, 1);
  assert.deepEqual(store.routes.studySetCards({ collectionId: "new", id }).ids, [b.id]);
});
