import assert from "node:assert/strict";
import test from "node:test";
import type { Call, Command } from "@orbit/contracts";
import { listen } from "../src/server.ts";

test("domain routes reject incompatible inputs before dispatch and preserve null receipts", async (t) => {
  const dispatched: Command[] = [];
  const call: Call = async (command) => {
    dispatched.push(command);
    return null;
  };
  const server = await listen(call, false);
  t.after(() => server.close());
  const { origin, hash } = new URL(server.url);
  function post(command: Command, input: unknown) {
    return fetch(origin + "/api", {
      method: "POST",
      headers: { authorization: "Bearer " + hash.slice(1) },
      body: JSON.stringify({ command, input }),
    });
  }

  const search = { query: "", scope: "all", page: 0 };
  const invalid: [Command, unknown][] = [
    ["browseNotes", { ...search, includeAnswer: false }],
    ["browseNotes", { ...search, includeRetrievability: true }],
    ["browseNoteGrid", { ...search, dueOrder: "asc" }],
    ["browseCardGrid", { ...search, pageSize: 10 }],
    ["browseCards", { ...search, includeFaces: true }],
    ["browserSelection", { noteIds: [1], cardIds: [2] }],
    ["previewMoveDeckBranches", { deckIds: [1, 0], parentId: null }],
    ["statisticsCards", { startMs: 0, endMs: 1, rating: 5 }],
    ["saveFields", { modelId: 1 }],
    ["createNote", {}],
    ["scheduleCards", { ticket: "a".repeat(32), change: { action: "grade", rating: "invalid" } }],
    ["previewFace", { cardId: 1, side: "bad", typedAnswer: "" }],
    ["manageFilter", { deckId: 1, action: "bad" }],
    ["editStudySet", {}],
    // A valid desktop command must still be rejected on the web listener.
    ["native", { action: "settings" }],
    ["chooseImport", {}],
    ["syncOverview", {}],
    ["listMedia", { profile: "P" }],
    ["saveCustomScheduling", { profile: "P", previous: "", source: "" }],
    ["repairDatabase", {}],
    ["restoreBackup", { id: "a".repeat(64) }],
  ];
  for (const [command, input] of invalid) {
    const response = await post(command, input);
    assert.equal(response.status, 400, command);
    assert.deepEqual(await response.json(), { error: "Unsupported action." }, command);
  }
  assert.deepEqual(dispatched, []);
  const response = await post("setForecastBacklog", { show: false });
  assert.equal(response.status, 200);
  assert.equal(await response.json(), null);
  assert.deepEqual(dispatched, ["setForecastBacklog"]);
});
