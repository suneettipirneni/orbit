// Run with node --test apps/sync/benchmark-collection.ts after a release build.
// Use the navigation benchmark's database, excluding browser and HTTP work.
import assert from "node:assert/strict";
import test from "node:test";
import { openCollection } from "@orbit/anki.js";
import { testDirectory } from "../../scripts/test/directory.ts";
import { cardGridSource, notePage } from "../../packages/collection/src/native/browser/grid.ts";
import { findIds, pageResults } from "../../packages/collection/src/native/browser/search.ts";
import { readStudyStatistics } from "../../packages/collection/src/statistics/report.ts";
import { maintain } from "../../packages/sync-client/src/queries/maintain.ts";
import { appendRows } from "../mobile/src/browser-rows.ts";
import { seed } from "./test/navigation/profile.ts";

function measure(label: string, run: () => unknown, samples = 9) {
  run();
  const times = Array.from({ length: samples }, () => {
    const start = performance.now();
    run();
    return performance.now() - start;
  }).sort((a, b) => a - b);
  console.log(label, { samples, medianMs: +times[Math.floor(samples / 2)].toFixed(2) });
}

test("large collection reads", (t) => {
  const timing = { today: 0, cutoff: 1800000000 };
  const path = seed(testDirectory(t), timing.cutoff * 1000);
  for (const deck of [undefined, 1]) {
    for (const days of [7, 365] as const) {
      const read = () => readStudyStatistics(path, days, timing, deck, false);
      const count = read().history.reduce(
        (sum, day) => sum + day.answers.reduce((a, b) => a + b, 0),
        0,
      );
      assert.equal(count, Math.min(1000000, Math.floor((days * 86400000) / 31000)));
      measure(`${days} days, ${deck ? "one deck" : "all decks"}`, read, 5);
    }
  }
  using core = openCollection(path);
  const input = { query: "is:review", scope: "all", mode: "cards", page: 1 } as const;
  const full = () => findIds(core, input, {});
  const page = () => pageResults(core, "cards", input, 50);
  const ids = full();
  assert.equal(ids.length, 100000);
  assert.deepEqual(page(), { page: 1, pageSize: 50, total: ids.length, rows: ids.slice(50, 100) });
  measure("all matching IDs", full);
  measure("second page of matching IDs", page);
  const grid = { query: "", scope: "all", page: 1, includeRetrievability: false } as const;
  for (const show of [false, true]) {
    const cards = () => cardGridSource(core, { ...grid, includeAnswer: show });
    const notes = () => notePage(core, { ...grid, includeFaces: show });
    assert.equal(cards().rows.length, 50);
    assert.equal(notes().rows.length, 50);
    measure(`50 cards, answers ${show}`, cards, 31);
    measure(`50 notes, faces ${show}`, notes, 31);
  }
});

test("live table updates with unchanged order", () => {
  const rows = Array.from({ length: 100000 }, (_, id) => ({ id, active: false }));
  const changes = rows
    .slice(0, 1000)
    .map((before) => ({ before, after: { ...before, active: true } }));
  const update = () =>
    maintain(
      rows,
      changes,
      () => true,
      (a, b) => a.id - b.id,
    );
  assert.equal(update()?.[999].active, true);
  assert.equal(rows[999].active, false);
  measure("1000 edits in 100000 rows", update);
});

test("appending mobile browser pages", () => {
  const rows = Array.from({ length: 30000 }, (_, id) => ({
    id: String(id),
    title: "",
    marked: false,
    deck: "",
    queue: 0,
  }));
  const pages = Array.from({ length: rows.length / 60 }, (_, i) => ({
    total: rows.length,
    rows: rows.slice(i * 60, i * 60 + 60),
  }));
  const append = () => {
    let result;
    for (const page of pages) result = appendRows(page, result);
    return result!;
  };
  assert.deepEqual(append().blocks.flat(), rows);
  measure("append 500 mobile pages", append);
});
