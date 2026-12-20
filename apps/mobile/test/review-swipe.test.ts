import { deepEqual, equal } from "node:assert/strict";
import test from "node:test";
import {
  answerFits,
  flight,
  stackLayers,
  swipeDirections,
  swipePreview,
} from "../src/review-swipe.ts";

test("each rating has a status symbol independent of its swipe direction", () => {
  for (const [grade, icon, x, y] of [
    ["again", "xmark.circle.fill", -1, 0],
    ["hard", "exclamationmark.triangle.fill", 0, 1],
    ["good", "checkmark.circle.fill", 1, 0],
    ["easy", "star.fill", 0, -1],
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

test("a fitting question cannot enable swipe grading before the answer is measured", () => {
  equal(answerFits(undefined, 500, 26), false);
  equal(answerFits({ y: 130, height: 0 }, 452, 26), false);
  equal(answerFits({ y: 130, height: 340 }, 452, 26), false);
  equal(answerFits({ y: 130, height: 296 }, 452, 26), true);
  equal(answerFits({ y: 130, height: 296 }, 452, 40), false);
  equal(answerFits({ y: 130, height: 296 }, 320, 26), false);
});

test("release preserves the drag arc and fast swipes leave sooner without changing the grade", () => {
  const slow = flight("good", 390, 840, 82, -21, 0, 0);
  const fast = flight("good", 390, 840, 82, -21, 1400, -310);
  equal(slow.y, -21);
  equal(fast.y < slow.y, true);
  equal(fast.duration < slow.duration, true);
  equal(fast.x >= 390, true);
  equal(flight("again", 390, 840, -422, 0, 240, 0).x < -422, true);
  equal(flight("easy", 390, 840, 17, -80, -15, -1000).y < 0, true);
  equal(flight("hard", 390, 840, 18, 99, 0, 1000).x, 18);
});

test("the stack thins to a single card as the queue runs out", () => {
  deepEqual(stackLayers(80), [4, 3, 2, 1]);
  deepEqual(stackLayers(4), [3, 2, 1]);
  deepEqual(stackLayers(3), [2, 1]);
  deepEqual(stackLayers(2), [1]);
  deepEqual(stackLayers(1), []);
  deepEqual(stackLayers(0), []);
});
