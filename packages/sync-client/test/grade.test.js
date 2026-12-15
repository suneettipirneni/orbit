import assert from "node:assert/strict";
import test from "node:test";
import { submitCommand } from "../src/index.ts";

test("a lost grade reply triggers exactly one local receipt lookup, never a second grade", async () => {
  const calls = [];
  const grade = await submitCommand(
    "turn",
    async (id) => {
      calls.push("grade " + id);
      throw Error("worker closed");
    },
    async (id) => {
      calls.push("lookup " + id);
      return [];
    },
  );
  assert.deepEqual(grade, []);
  assert.deepEqual(calls, ["grade turn", "lookup turn"]);
});

test("a normal grade never waits for a second read", async () => {
  const result = await submitCommand(
    "turn",
    async () => [32],
    async () => assert.fail("unexpected recovery"),
  );
  assert.deepEqual(result, [32]);
});

test("missing or unavailable receipts preserve the original error", async () => {
  const original = Error("Card changed");
  for (const lookup of [
    async () => null,
    async () => {
      throw Error("unavailable");
    },
  ]) {
    await assert.rejects(
      submitCommand(
        "turn",
        async () => {
          throw original;
        },
        lookup,
      ),
      (error) => error === original,
    );
  }
});
