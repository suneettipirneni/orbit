export interface SimulationOptions {
  days: number;
  additionalCards: number;
  newPerDay: number;
  reviewsPerDay: number;
  retentionPercent: number;
  includeExisting: boolean;
}
export interface SimulationResult {
  accumulatedKnowledgeAcquisition: number[];
  dailyReviewCount: number[];
  dailyNewCount: number[];
  dailyTimeCost: number[];
}
export function validSimulationOptions(input: unknown): input is SimulationOptions {
  if (!input || typeof input !== "object") return false;
  const v = input as SimulationOptions;
  const integer = (n: number, min: number, max: number) =>
    Number.isSafeInteger(n) && n >= min && n <= max;
  return (
    integer(v.days, 1, 3650) &&
    integer(v.additionalCards, 0, 1000000) &&
    integer(v.newPerDay, 0, 99999) &&
    integer(v.reviewsPerDay, 0, 99999) &&
    Number.isFinite(v.retentionPercent) &&
    v.retentionPercent >= 70 &&
    v.retentionPercent <= 99 &&
    typeof v.includeExisting === "boolean"
  );
}
