import { testCollection } from "./fixtures/collection.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { customSchedulingCommands } from "../src/native/custom-scheduling.ts";

test("custom scheduling edits validate syntax without executing, detect conflicts and support history", async (t) => {
  let { core, reopen } = await testCollection(t);
  const api = customSchedulingCommands(core, "User 1");
  assert.equal(api.customScheduling().source, "");
  const source = 'throw new Error("Do not execute when saving");';
  const input = { profile: "User 1", previous: "", source };
  api.saveCustomScheduling(input);
  const history = core.invoke("GetUndoStatus");
  api.saveCustomScheduling(input);
  assert.deepEqual(core.invoke("GetUndoStatus"), history);
  assert.equal(api.customScheduling().source, source);
  core.invoke("Undo");
  assert.equal(api.customScheduling().source, "");
  core.invoke("Redo");
  assert.equal(api.customScheduling().source, source);
  assert.throws(() => api.saveCustomScheduling({ ...input, source: "const = broken" }), /changed/);
  assert.throws(() =>
    api.saveCustomScheduling({ ...input, previous: source, source: "const = broken" }),
  );
  assert.throws(() => api.saveCustomScheduling({ ...input, profile: "Other" }), /profile/);
  assert.equal(api.customScheduling().source, source);
  core = reopen();
  const reopened = customSchedulingCommands(core, "User 1");
  assert.equal(reopened.customScheduling().source, source);
  reopened.saveCustomScheduling({ profile: "User 1", previous: source, source: "" });
  assert.equal(reopened.customScheduling().source, "");
});
