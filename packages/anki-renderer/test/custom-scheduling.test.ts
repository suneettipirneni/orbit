import assert from "node:assert/strict";
import test from "node:test";
import {
  transformScheduling,
  type SchedulingStates,
} from "../src/node/study/custom-scheduling/transform.ts";

function states(): SchedulingStates {
  return {
    current: { normal: { new: { position: 1 } } },
    again: { normal: { learning: { scheduledSecs: 60 } } },
    hard: { normal: { learning: { scheduledSecs: 90 } } },
    good: { normal: { review: { scheduledDays: 1 } } },
    easy: { normal: { review: { scheduledDays: 4 } } },
  };
}

test("custom rules mutate states and independently inherited per-rating data", () => {
  const input = states();
  const output = transformScheduling(
    `
    await Promise.resolve();
    if (ctx.deckName === "Default") states.good.normal.review.scheduledDays = 12;
    customData.good.count++;
    customData.easy = { replacement: true };
  `,
    input,
    { deckName: "Default" },
    '{"count":2}',
  );
  assert.equal(
    (output.good.normal as { review: { scheduledDays: number } }).review.scheduledDays,
    12,
  );
  assert.equal(output.good.customData, '{"count":3}');
  assert.equal(output.hard.customData, '{"count":2}');
  assert.equal(output.easy.customData, '{"replacement":true}');
  assert.deepEqual(input, states(), "Host input must remain unchanged");
});

test("invalid prior data starts empty and trailing comments do not swallow wrapper", () => {
  const output = transformScheduling(
    "customData.good.value = 1; // trailing",
    states(),
    {},
    "not json",
  );
  assert.equal(output.good.customData, '{"value":1}');
  assert.equal(output.again.customData, "{}");
});

test("scripts have no host APIs and cannot leak state to the next execution", () => {
  const output = transformScheduling(
    `
    customData.good.apis = [typeof process, typeof require, typeof fetch, typeof window];
    globalThis.marker = 123;
  `,
    states(),
    {},
    "{}",
  );
  assert.deepEqual(JSON.parse(output.good.customData as string).apis, Array(4).fill("undefined"));
  const next = transformScheduling("customData.good.marker = typeof marker;", states(), {}, "{}");
  assert.equal(next.good.customData, '{"marker":"undefined"}');
});

test("errors, unresolved promises, malformed states and infinite work fail without hanging", () => {
  for (const source of [
    'throw new Error("broken rule")',
    "await new Promise(() => {})",
    "delete states.good",
    "while (true) {}",
    "while (true) { await Promise.resolve(); }",
    'await import("node:fs")',
    "const allocations = []; while (true) allocations.push(new Array(100000).fill(42));",
    "const = invalid",
  ])
    assert.throws(() => transformScheduling(source, states(), {}, "{}"), /Custom scheduling:/);
  assert.equal(
    transformScheduling("", states(), {}, "{}").good.customData,
    "{}",
    "Failure must not poison later runs",
  );
});

test("scheduling context exposes Anki's uint64 seed as a lossless bigint", () => {
  const output = transformScheduling(
    "customData.good.seed = (ctx.seed + 1n).toString(); customData.good.type = typeof ctx.seed;",
    states(),
    { seed: "18446744073709551614", deckName: "Default" },
    "{}",
  );
  assert.deepEqual(JSON.parse(output.good.customData as string), {
    seed: "18446744073709551615",
    type: "bigint",
  });
});
