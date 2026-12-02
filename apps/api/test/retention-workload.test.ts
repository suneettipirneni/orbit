import assert from "node:assert/strict";
import test from "node:test";
import type { Call, Commands } from "@orbit/contracts";
import { listen } from "../src/server.ts";

test("retention workload rejects malformed jobs and parameter sources before dispatch", async () => {
  const input = { ticket: "a".repeat(32), job: "b".repeat(32), presetId: 1, parameters: [] };
  let dispatched = 0;
  const call: Call = async (command, request) => {
    assert.equal(command, "presetRetentionWorkload");
    assert.deepEqual(request, input);
    dispatched++;
    return { costs: { "90": 1 } } as Commands[typeof command]["output"];
  };
  const server = await listen(call, false);
  try {
    const url = new URL(server.url);
    const post = (request: unknown) =>
      fetch(url.origin + "/api", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer " + url.hash.slice(1),
        },
        body: JSON.stringify({ command: "presetRetentionWorkload", input: request }),
      });
    for (const request of [
      null,
      {},
      ...[
        { ticket: "bad" },
        { job: "bad" },
        { presetId: 0 },
        { parameters: [1] },
        { parameters: "invalid" },
        { optimizationId: "c".repeat(32) },
      ].map((change) => ({ ...input, ...change })),
    ])
      assert.equal((await post(request)).status, 400);
    assert.equal(dispatched, 0);
    assert.equal((await post(input)).status, 200);
    assert.equal(dispatched, 1);
  } finally {
    await server.close();
  }
});
