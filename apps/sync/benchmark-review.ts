// Run serially so independent browser launches do not compete for CPU.
import assert from "node:assert/strict";
import test from "node:test";
import { conditions } from "./test/review-fixture.ts";
import { largeLibrary } from "./test/review-library.ts";
import { runReview } from "./test/review-run.ts";

function size(name: string, fallback: number) {
  const value = Number(process.env[name] ?? fallback);
  assert(
    Number.isSafeInteger(value) && value > 0 && value <= 1000,
    name + " must be an integer from 1 to 1000",
  );
  return value;
}
const reconnect = process.env.ORBIT_REVIEW_RECONNECT === "1";
const rich = process.env.ORBIT_REVIEW_RICH === "1";
const large = rich || process.env.ORBIT_REVIEW_LARGE === "1";
const turns = size("ORBIT_REVIEW_TURNS", reconnect ? 160 : 16);
const launches = size("ORBIT_REVIEW_LAUNCHES", 1);
const timeout = 90000 + turns * 1000;
function distribution(values: number[]) {
  const sorted = values.slice().sort((a, b) => a - b);
  const at = (p: number) => Math.round(sorted[Math.ceil(p * sorted.length) - 1] * 10) / 10;
  return { p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1) };
}

for (const mode of conditions)
  for (const motion of [false, true]) {
    test(
      "review " + mode + " " + (motion ? "motion" : "reduced"),
      { timeout: timeout * launches + 5000 },
      async (t) => {
        // Each child owns its renderer, database, relay and cleanup callbacks.
        // Pool raw observations. Averaging per-launch percentiles hides tails.
        const library = large ? largeLibrary(t, rich) : undefined;
        const runs: Awaited<ReturnType<typeof runReview>>[] = [];
        for (let launch = 1; launch <= launches; launch++) {
          await t.test("launch " + launch, { timeout }, async (child) => {
            runs.push(await runReview(child, mode, motion, turns, launch, library, reconnect));
          });
          assert.equal(runs.length, launch, "No partial report after a failed launch");
        }
        const transfers = runs.flatMap((run) => run.reconnect ?? []);
        const samples = runs.flatMap((run) => run.samples);
        assert.equal(samples.length, turns * launches);
        const images = runs.flatMap((run) => run.imageTimes);
        if (rich) assert.equal(images.length, samples.length);
        const longTasks = runs.flatMap((run) => run.longTasks);
        const replay = samples.filter((s) => s.replaying);
        const feedback = replay.map((s) => s.feedbackFrame).filter((n) => n > 0);
        const visible = samples.map((s) => s.feedbackFrame).filter((n) => n > 0);
        console.log({
          mode,
          large,
          ...(rich && { revealToImage: distribution(images) }),
          motion,
          launches,
          turns,
          unavailable: runs.reduce((n, r) => n + r.unavailable, 0),
          ...(transfers.length && {
            firstPageMs: transfers.map((r) => Math.round(r.first)),
            backlogMs: transfers.map((r) => Math.round(r.drained)),
          }),
          during: replay.length,
          ...(replay.length && {
            replayDispatchToReceipt: distribution(replay.map((s) => s.dispatchToReceipt)),
            replayOwnerRoundTrip: distribution(replay.map((s) => s.ownerRoundTrip)),
            replayReady: distribution(replay.map((s) => s.ready)),
            replayFeedbackFrame: feedback.length ? distribution(feedback) : null,
            replayMissingFeedback: replay.length - feedback.length,
            replayBlankFrames: replay.reduce((n, s) => n + s.blanks, 0),
          }),
          count: samples.length,
          longTasks: longTasks.length,
          longestTask: longTasks.length ? Math.max(...longTasks) : null,
          dispatchToReceipt: distribution(samples.map((s) => s.dispatchToReceipt)),
          ownerRoundTrip: distribution(samples.map((s) => s.ownerRoundTrip)),
          ready: distribution(samples.map((s) => s.ready)),
          frame: distribution(samples.map((s) => s.frame)),
          feedback: distribution(samples.map((s) => s.feedback)),
          feedbackFrame: visible.length ? distribution(visible) : null,
          selectedFrames: visible.length,
          missingFeedback: samples.length - visible.length,
          blankFrames: samples.reduce((n, s) => n + s.blanks, 0),
        });
      },
    );
  }
