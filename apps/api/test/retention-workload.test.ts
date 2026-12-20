import test from "node:test";
import { routeChecks } from "./fixtures/routes.ts";

test("retention workload rejects malformed jobs and parameter sources before dispatch", async (t) => {
  const { reject, accept } = await routeChecks(t);
  const input = { ticket: "a".repeat(32), job: "b".repeat(32), presetId: 1, parameters: [] };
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
    await reject("presetRetentionWorkload", request);
  await accept("presetRetentionWorkload", input, { costs: { "90": 1 } });
});
