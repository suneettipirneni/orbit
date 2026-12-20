import test from "node:test";
import { routeChecks } from "./fixtures/routes.ts";
import type { Command } from "@orbit/contracts";

test("domain routes reject incompatible inputs before dispatch and preserve null receipts", async (t) => {
  const { reject, accept } = await routeChecks(t);
  const search = { query: "", scope: "all", page: 0 };
  const invalid: [Command, unknown][] = [
    ["browseNotes", { ...search, includeAnswer: false }],
    ["browseNotes", { ...search, includeRetrievability: true }],
    ["browseNoteGrid", { ...search, dueOrder: "asc" }],
    ["browseCardGrid", { ...search, pageSize: 10 }],
    ["browseCards", { ...search, includeFaces: true }],
    ["browserSelection", { noteIds: [1], cardIds: [2] }],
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
  for (const [command, input] of invalid) await reject(command, input);
  await accept("setForecastBacklog", { show: false });
});
