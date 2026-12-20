import assert from "node:assert/strict";
import test from "node:test";
import { lineCounts } from "./line-counts.mjs";

test("shared source lines count once and partial ranges stay uncovered", () => {
  const shared = "packages/shared/src/index.ts";
  const unused = "apps/web/src/lazy.ts";
  const files = [
    { sourcePath: shared, data: { lines: { 1: 0, 2: 3, 3: "1/2" } } },
    { sourcePath: shared, data: { lines: { 1: 1, 2: 0, 4: 0 } } },
    { sourcePath: unused, data: { lines: { 1: 0 } } },
  ];
  const expected = {
    "packages/shared": { covered: 2, total: 4 },
    "apps/web": { covered: 0, total: 1 },
    total: { covered: 2, total: 5 },
  };
  assert.deepEqual(lineCounts(files, [shared, unused]), expected);
  assert.deepEqual(lineCounts(files.reverse(), [shared, unused]), expected);
  assert.throws(() => lineCounts([], [unused]), /Missing coverage sources/);
});
