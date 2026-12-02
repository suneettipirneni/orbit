import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  transformScheduling,
  type SchedulingStates,
} from "../src/node/study/custom-scheduling/transform.ts";
const script = readFileSync(new URL("./fixtures/fsrs4anki/scheduler.txt", import.meta.url), "utf8");
const states = (): SchedulingStates => ({
  current: { normal: { new: { position: 1 } } },
  again: { normal: { learning: { scheduledSecs: 60 } } },
  hard: { normal: { learning: { scheduledSecs: 90 } } },
  good: { normal: { review: { scheduledDays: 1 } } },
  easy: { normal: { review: { scheduledDays: 4 } } },
});
test("unmodified FSRS4Anki 6.1.1 runs with native context and persists per-rating memory", () => {
  assert.equal(
    createHash("sha256").update(script).digest("hex"),
    "f323accb38ee17c792a7685a9c9ac7f5e7c3c7b9544d6e5f8a01e68000f1b84e",
  );
  const result = transformScheduling(script, states(), { deckName: "Default", seed: "42" }, "{}");
  assert.deepEqual(
    result,
    transformScheduling(script, states(), { deckName: "Default", seed: "42" }, "{}"),
  );
  assert.deepEqual(result.good.normal, { review: { scheduledDays: 2 } });
  assert.deepEqual(result.easy.normal, { review: { scheduledDays: 7 } });
  for (const rating of ["again", "hard", "good", "easy"] as const) {
    const memory = JSON.parse(String(result[rating].customData));
    assert.equal(memory.v, "v6.1.1");
    assert.ok(memory.s > 0);
    assert.ok(memory.d >= 1 && memory.d <= 10);
  }
});
test("optional FSRS DOM diagnostics fail explicitly without weakening runtime isolation", () => {
  assert.throws(
    () =>
      transformScheduling(
        script.replace("const display_memory_state = false;", "const display_memory_state = true;"),
        states(),
        { deckName: "Default", seed: "42" },
        "{}",
      ),
    /document/,
  );
});

test("FSRS review, learning, relearning and deck overrides match V8 execution", async () => {
  const { runInNewContext } = await import("node:vm");
  const review = { scheduledDays: 20, elapsedDays: 23, easeFactor: 2.5, lapses: 1 };
  const currentStates = [
    { normal: { review } },
    { normal: { learning: { scheduledSecs: 60, elapsedSecs: 60 } } },
    { normal: { relearning: { review, learning: { scheduledSecs: 60, elapsedSecs: 60 } } } },
    { filtered: { rescheduling: { originalState: { review } } } },
  ];
  // Exercise a real deck override without changing the vendored source fixture.
  const customized = script.replace('"requestRetention": 0.9,', '"requestRetention": 0.8,');
  for (const source of [script, customized]) {
    for (const deckName of [
      "Default",
      "MainDeck1::Child",
      "MainDeck2::SubDeck::SubSubDeck::Child",
    ]) {
      for (const current of currentStates) {
        for (const prior of ["{}", '{"s":20,"d":5,"seed":19,"extra":"preserve"}']) {
          const input = states();
          input.current = current;
          input.hard = { normal: { review: { ...review } } };
          const context = { deckName, seed: "18446744073709551615" };
          const actual = transformScheduling(source, input, context, prior);
          // The fixture is trusted, checksum-pinned test code. V8 supplies an independent
          // JS engine; only JSON data is exposed, with a bounded execution timeout.
          const expected = JSON.parse(
            runInNewContext(
              `
            const states = JSON.parse(input);
            states.current.customData = prior;
            const customData = Object.fromEntries(["again","hard","good","easy"].map(rating => [rating, JSON.parse(prior)]));
            const ctx = { deckName, seed: BigInt(seed) };
            (function(states, customData, ctx) { ${source}\n })(states, customData, ctx);
            for (const rating of ["again","hard","good","easy"]) states[rating].customData = JSON.stringify(customData[rating]);
            JSON.stringify(states);
          `,
              { input: JSON.stringify(input), prior, ...context },
              { timeout: 1000 },
            ),
          );
          assert.deepEqual(actual, expected, JSON.stringify({ deckName, current, prior }));
        }
      }
    }
  }
});
