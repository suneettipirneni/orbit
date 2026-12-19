import { equal } from "node:assert/strict";
import test from "node:test";
import { reviewShortcut } from "../src/review-shortcut.ts";

test("Space and Return reveal the question before they can grade it Good", () => {
  equal(reviewShortcut("confirm", false), "reveal");
  equal(reviewShortcut("confirm", true), "good");
});

test("number keys only rate a revealed answer, in the same order as desktop", () => {
  for (const [key, grade] of [
    ["1", "again"],
    ["2", "hard"],
    ["3", "good"],
    ["4", "easy"],
  ] as const) {
    equal(reviewShortcut(key, false), undefined);
    equal(reviewShortcut(key, true), grade);
  }
});
