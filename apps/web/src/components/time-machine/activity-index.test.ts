import assert from "node:assert/strict";
import test from "node:test";
import { indexActivity } from "./activity-index.ts";

test("timeline range totals and step controls agree with scanning each visible timestamp", () => {
  const rows = [0, 2, 3, 8, 11, 14, 15].map((time, i) => ({ time, count: i + 1 }));
  const activity = indexActivity(rows);
  for (const scope of [
    { from: 2, to: 14 },
    { from: 3, to: 3 },
    { from: 4, to: 7 },
  ]) {
    const visible = rows.filter((row) => row.time >= scope.from && row.time <= scope.to);
    for (let from = 0; from <= 15; from++)
      for (let to = from; to <= 15; to++) {
        const selected = visible.filter((row) => row.time >= from && row.time <= to);
        assert.deepEqual(activity.selection({ from, to }, scope), {
          events: selected.reduce((sum, r) => sum + r.count, 0),
          previous: selected.at(-2)?.time,
          next: visible.find((row) => row.time > to)?.time,
        });
      }
  }
  assert.equal(activity.selection({ from: 12, to: 11 }).events, 0);
  assert.deepEqual(activity.histogram(2, 14, 4), [5, 0, 4, 11]);
  assert.deepEqual(activity.histogram(3, 3, 2), [3, 0]);
  assert.deepEqual(indexActivity([]).histogram(0, 1, 2), [0, 0]);
});

test("calendar markers include the next local midnight and skip idle days", () => {
  const rows = [
    new Date(2026, 2, 8),
    new Date(2026, 2, 8, 23, 59),
    new Date(2026, 2, 9),
    new Date(2026, 2, 15),
  ].map((date) => ({ time: +date, count: 1 }));
  assert.deepEqual(
    indexActivity(rows).recordedDays(),
    new Set(rows.map((row) => new Date(row.time).toDateString())),
  );
});
