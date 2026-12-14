import { deepEqual } from "node:assert/strict";
import test from "node:test";
import { reviewSteps } from "../src/review-steps.ts";

test("review refresh can expire tickets and never acquires another session's undo", () => {
  deepEqual(reviewSteps([], [20, 19], "refresh"), []);
  const first = reviewSteps([], [21, 20], "grade");
  const second = reviewSteps(first, [22, 21, 20], "grade");
  deepEqual(second, [22, 21]);
  deepEqual(reviewSteps(second, [22, 21, 20], "refresh"), second);
  deepEqual(reviewSteps(second, [22], "refresh"), [22]);
  deepEqual(reviewSteps(second, [23, 22, 21], "refresh"), []);
  deepEqual(reviewSteps(second, [], "refresh"), []);
  deepEqual(reviewSteps(second, [25, 24, 22], "grade"), [25]);
  deepEqual(reviewSteps(second, [], "grade"), []);
});
