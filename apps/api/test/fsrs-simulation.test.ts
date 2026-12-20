import test from "node:test";
import { routeChecks } from "./fixtures/routes.ts";

for (const endpoint of ["simulateDeckPreset", "estimatePresetRetention"] as const)
  test(`${endpoint} API validates the complete request before dispatch`, async (t) => {
    const { reject, accept } = await routeChecks(t);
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
    const result =
      endpoint === "estimatePresetRetention"
        ? { retentionPercent: 85.25 }
        : {
            dailyNewCount: [2],
            dailyReviewCount: [0],
            dailyTimeCost: [30],
            accumulatedKnowledgeAcquisition: [2],
          };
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
    ])
      await reject(endpoint, invalid);
    await accept(endpoint, input, result);
  });
