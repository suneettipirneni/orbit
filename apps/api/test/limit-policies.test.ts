import assert from "node:assert/strict";
import test from "node:test";
import type { Call } from "@orbit/contracts";
import { listen } from "../src/server.ts";

test("daily-limit policy API rejects malformed and unknown rules before dispatch", async () => {
  const input = {
    ticket: "a".repeat(32),
    overrides: { deckNew: null, deckReview: null, todayNew: null, todayReview: null },
    policy: { applyAllParentLimits: true },
  };
  let dispatched = 0;
  const call: Call = async (command, request) => {
    assert.equal(command, "saveDeckLimits");
    assert.deepEqual(request, input);
    dispatched++;
    return null;
  };
  const server = await listen(call, false);
  try {
    const url = new URL(server.url);
    const post = (policy: unknown) =>
      fetch(url.origin + "/api", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer " + url.hash.slice(1),
        },
        body: JSON.stringify({ command: "saveDeckLimits", input: { ...input, policy } }),
      });
    for (const policy of [
      null,
      [],
      {},
      true,
      { applyAllParentLimits: 1 },
      { newCardsIgnoreReviewLimit: "true" },
      { unknown: true },
      { applyAllParentLimits: true, unknown: false },
    ])
      assert.equal((await post(policy)).status, 400);
    assert.equal(dispatched, 0);
    assert.equal((await post(input.policy)).status, 200);
    assert.equal(dispatched, 1);
  } finally {
    await server.close();
  }
});
