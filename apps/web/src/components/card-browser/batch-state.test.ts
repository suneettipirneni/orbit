import assert from "node:assert/strict";
import test from "node:test";
import { empty, reduce, type Undo } from "./batch-state.ts";

test("a range arriving after a different context click cannot replace the selection", () => {
  const first = reduce(empty, { type: "contextRow", id: 1 });
  const range = { type: "rangeReady", anchor: 1, checked: true, ids: [1, 2, 3] } as const;
  const selected = reduce(first, { ...range, ids: [...range.ids] });
  assert.deepEqual([...selected.ids], [1, 2, 3]);
  assert.deepEqual([...first.ids], [1]);
  const panel = reduce(selected, { type: "open", panel: "move" });
  const context = reduce(panel, { type: "contextRow", id: 2 });
  assert.equal(context.panel, undefined);
  assert.equal(context.ids, selected.ids);
  const next = reduce(context, { type: "contextRow", id: 4 });
  assert.equal(reduce(next, { ...range, ids: [...range.ids] }), next);
  const last = reduce(panel, { type: "check", checked: false, ids: [1, 2, 3] });
  assert.equal(last.panel, undefined);
  assert.equal(last.ids.size, 0);
});

test("retry preserves the panel and successful edits retire the all-matches revision", () => {
  const all = reduce(empty, { type: "matches", ids: [1, 2], revision: 8 });
  const open = reduce(all, { type: "open", panel: "tags", tagMode: "add" });
  const failure = reduce(open, { type: "failed", message: "locked" });
  assert.equal(failure.error, "locked");
  assert.equal(failure.matchesRevision, 8);
  assert.deepEqual(reduce(failure, { type: "submit" }), open);
  assert.equal(reduce(failure, { type: "close" }).error, "");
  const undo: Undo = { command: "undoTags", message: "Restored", ticket: "ticket" };
  const saved = reduce(open, { type: "saved", message: "Saved", undo, keepSelection: true });
  assert.equal(saved.ids, all.ids);
  assert.equal(saved.matchesRevision, undefined);
  assert.equal(saved.undo, undo);
  const restored = reduce(saved, { type: "saved", message: undo.message });
  assert.equal(restored.ids.size, 0);
  assert.equal(restored.undo, undefined);
  assert.equal(reduce(restored, { type: "clear" }), empty);
  assert.equal(reduce(all, { type: "matches", revision: 9, ids: [] }).notice, "No matches remain.");
});
