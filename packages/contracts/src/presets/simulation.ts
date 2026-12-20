export interface SimulationOptions {
  /** Number of study days in scope. */
  days: number;
  /** Extra new cards to include in the simulated workload. */
  additionalCards: number;
  /** Number of new cards introduced per simulated day. */
  newPerDay: number;
  /** Daily review budget for the simulation. */
  reviewsPerDay: number;
  /** Target recall rate as a percentage. */
  retentionPercent: number;
  /** Include previously scheduled cards in the simulation. */
  includeExisting: boolean;
}
export interface SimulationResult {
  /** Cumulative knowledge gain at each simulation step. */
  accumulatedKnowledgeAcquisition: number[];
  /** Reviews scheduled on each simulated day. */
  dailyReviewCount: number[];
  /** New cards introduced on each simulated day. */
  dailyNewCount: number[];
  /** Estimated study time for each simulated day. */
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
