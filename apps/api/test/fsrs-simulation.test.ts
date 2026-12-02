import assert from "node:assert/strict";
import test from "node:test";
import type { Call, Commands } from "@orbit/contracts";
import { listen } from "../src/server.ts";

for (const endpoint of ["simulateDeckPreset", "estimatePresetRetention"] as const)
  test(`${endpoint} API validates the complete request before dispatch`, async () => {
    const input = {
      ticket: "a".repeat(32),
      job: "b".repeat(32),
      presetId: 1,
      days: 30,
      additionalCards: 20,
      newPerDay: 2,
      reviewsPerDay: 50,
      retentionPercent: 90,
      includeExisting: true,
    };
    let dispatched = 0;
    const result =
      endpoint === "estimatePresetRetention"
        ? { retentionPercent: 85.25 }
        : {
            dailyNewCount: [2],
            dailyReviewCount: [0],
            dailyTimeCost: [30],
            accumulatedKnowledgeAcquisition: [2],
          };
    const call: Call = async (command, request) => {
      assert.equal(command, endpoint);
      assert.deepEqual(request, input);
      dispatched++;
      return result as Commands[typeof command]["output"];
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
          body: JSON.stringify({ command: endpoint, input: request }),
        });
      for (const invalid of [
        null,
        {},
        ...[
          { ticket: "bad" },
          { job: "bad" },
          { presetId: 0 },
          { days: 0 },
          { days: 3651 },
          { days: 1.5 },
          { additionalCards: -1 },
          { additionalCards: 1000001 },
          { newPerDay: "2" },
          { reviewsPerDay: 100000 },
          { retentionPercent: null },
          { retentionPercent: 100 },
          { includeExisting: 1 },
        ].map((change) => ({ ...input, ...change })),
      ]) {
        assert.equal((await post(invalid)).status, 400);
      }
      assert.equal(dispatched, 0);
      const response = await post(input);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), result);
      assert.equal(dispatched, 1);
    } finally {
      await server.close();
    }
  });
