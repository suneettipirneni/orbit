import assert from "node:assert/strict";
import test from "node:test";
import { createRelayAdapter } from "../src/index.ts";

// Device has received entry 1. Its first upload was accepted at 4,
// so while pulling the next page it can send another edit from 4.
//
//   local               relay
//     1 ---- pull ----> 2 ... 5   fingerprint X at 5
//     4 ---- push ---->       5   fingerprint Y at 5
//
// No response authorizes mixing two histories at the same position.
const packet = (digit) => ({ id: digit.repeat(24), body: digit.repeat(32) });
const first = packet("4"),
  second = packet("5");
const digest = (n) => String(n).repeat(64);

for (const mode of [
  "split",
  "mismatch and lost upload",
  "lost upload",
  "lost read",
  "same history",
]) {
  test("parallel replay and upload with " + mode, async () => {
    let cursor = 0;
    const requests = [];
    const client = createRelayAdapter({
      url: "https://example.test/v1/changes",
      token: digest(1),
      store: {
        status: () => ({ cursor, pending: 2, conflicts: 0 }),
        pending: () => ({ cursor, checkpoint: digest(cursor), packets: [first] }),
        pendingAfter: () => ({ cursor, checkpoint: digest(cursor), packets: [second] }),
        apply(next) {
          cursor = next;
          return { changed: [] };
        },
      },
      async fetch(_, request) {
        const input = JSON.parse(request.body);
        requests.push(input);
        const start = input.cursor;
        if (start && mode === "mismatch and lost upload")
          return new Response(null, { status: start === 1 ? 412 : 503 });
        if ((mode === "lost read" && start === 1) || (mode === "lost upload" && start === 4))
          return new Response(null, { status: 503 });
        const end = start + 1;
        const head = start === 0 ? 4 : 5;
        return Response.json({
          delta: 1,
          head,
          changes: [{ ...packet(String(end)), cursor: end, verdict: "accepted" }],
          checkpoints: {
            end: digest(end),
            head: mode === "split" && start === 1 ? digest(9) : digest(head),
          },
        });
      },
    });
    const step = () => client.step(false, AbortSignal.timeout(2000));
    assert.equal((await step()).cursor, 1);
    if (mode === "lost read" || mode === "lost upload") {
      await assert.rejects(step(), /503/);
      assert.equal(cursor, 1);
    } else {
      const result = await step();
      if (mode === "same history") {
        assert.equal(result.cursor, 2);
        assert.equal(result.historyMismatch, undefined);
      } else {
        assert.equal(result.historyMismatch, true);
        assert.equal(result.cursor, 1);
        assert.equal(result.pending, 2);
      }
    }
    assert.deepEqual(
      requests.slice(0, 3).map((r) => r.cursor),
      [0, 1, 4],
    );
    assert.deepEqual(requests[1].receipt, { cursor: 4, checkpoint: digest(4) });
    assert.equal(requests[2].checkpoint, digest(4));
  });
}

test("a hard pause takes precedence over a retryable server update on either channel of the exchange", async () => {
  const { combineUpload } = await import("../src/relay/upload-window.ts");
  const { RelayPause } = await import("../src/relay/response.ts");
  const upgrade = new RelayPause("Upgrade server", { updateRequired: "server" });
  const mismatch = new RelayPause("Different history", { historyMismatch: true });
  for (const [pull, push] of [
    [upgrade, mismatch],
    [mismatch, upgrade],
  ]) {
    await assert.rejects(
      combineUpload(Promise.reject(pull), Promise.reject(push), { cursor: 0, packets: [] }),
      (error) => error === mismatch,
    );
  }
});
