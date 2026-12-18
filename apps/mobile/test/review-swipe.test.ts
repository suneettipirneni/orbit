import { deepEqual, equal } from "node:assert/strict";
import test from "node:test";
import { swipeDirections, swipePreview } from "../src/review-swipe.ts";

test("the four rating arrows and the swipe targets agree", () => {
  for (const [grade, icon, x, y] of [
    ["again", "arrow.left", -1, 0],
    ["hard", "arrow.down", 0, 1],
    ["good", "arrow.right", 1, 0],
    ["easy", "arrow.up", 0, -1],
  ] as const) {
    const direction = swipeDirections[grade];
    equal(direction.icon, icon);
    equal(direction.x, x);
    equal(direction.y, y);
    deepEqual(swipePreview(x * 40, y * 40, 80), { grade, progress: 0.5 });
    deepEqual(swipePreview(x * 80, y * 80, 80), { grade, progress: 1 });
    deepEqual(swipePreview(x * 240, y * 240, 80), { grade, progress: 1 });
  }
});

test("pulling back, moving diagonally or changing direction updates the release target", () => {
  equal(swipePreview(5, 2, 80), null);
  deepEqual(swipePreview(-90, -20, 80), { grade: "again", progress: 1 });
  equal(swipePreview(-90, -85, 80), null);
  deepEqual(swipePreview(-20, -85, 80), { grade: "easy", progress: 1 });
  equal(swipePreview(-20, -79, 80)?.progress, 79 / 80);
  equal(swipePreview(0, 0, 80), null);
  equal(swipePreview(120, 120, 80), null);
});
