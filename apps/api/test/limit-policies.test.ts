import test from "node:test";
import { routeChecks } from "./fixtures/routes.ts";

test("daily-limit policy API rejects malformed and unknown rules before dispatch", async (t) => {
  const { reject, accept } = await routeChecks(t);
  const input = {
    ticket: "a".repeat(32),
    overrides: { deckNew: null, deckReview: null, todayNew: null, todayReview: null },
    policy: { applyAllParentLimits: true },
  };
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
    await reject("saveDeckLimits", { ...input, policy });
  await accept("saveDeckLimits", input);
});
