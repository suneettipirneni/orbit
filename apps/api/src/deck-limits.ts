import { validLimitPolicies } from "@orbit/contracts";
import type { Commands } from "@orbit/contracts";

type LimitsInput = Commands["saveDeckLimits"]["input"];
const limit = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 9999;

export function validDeckLimits(input: LimitsInput) {
  if ("policy" in input && !validLimitPolicies(input.policy)) return false;
  const overrides = input.overrides;
  if (
    !overrides ||
    typeof overrides !== "object" ||
    !(["deckNew", "deckReview", "todayNew", "todayReview"] as const).every(
      (key) => overrides[key] === null || limit(overrides[key]),
    )
  )
    return false;
  if (!("preset" in input)) return true;
  const entries = Object.entries(input.preset ?? {});
  return (
    entries.length > 0 &&
    entries.every(([key, value]) => (key === "new" || key === "review") && limit(value))
  );
}
