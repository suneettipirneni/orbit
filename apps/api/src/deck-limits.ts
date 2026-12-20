import { validOperationTicket } from "./operation-ticket.ts";
import { validLimitPolicies, type Commands } from "@orbit/contracts";
import { isRecord } from "./validation.ts";

type LimitsInput = Commands["saveDeckLimits"]["input"];
const limit = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 9999;

export function validDeckLimits(input: Record<string, unknown>): input is LimitsInput {
  if (!validOperationTicket(input.ticket)) return false;
  if ("policy" in input && !validLimitPolicies(input.policy)) return false;
  const overrides = input.overrides;
  if (
    !isRecord(overrides) ||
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
