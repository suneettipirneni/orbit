import type { RouteContext, RouteResult } from "./route-context.ts";
import { hourlyPeriods } from "@orbit/contracts";
import { validId, oneOf, safeInteger } from "./validation.ts";

export function routeStatistics(
  { call, reads, batch }: RouteContext,
  command: string,
  input?: Record<string, unknown>,
): RouteResult {
  if (
    command === "hourlyReviews" &&
    typeof input?.search === "string" &&
    oneOf(hourlyPeriods, input.days)
  )
    return call(command, { search: input.search, days: input.days });
  if (
    command === "distributionCardSearch" &&
    typeof input?.search === "string" &&
    oneOf(["ease", "difficulty", "retrievability"], input.metric) &&
    safeInteger(input.lower) &&
    input.lower >= 0 &&
    (input.upper === undefined || (safeInteger(input.upper) && input.upper > input.lower))
  )
    return call(command, {
      search: input.search,
      metric: input.metric,
      lower: input.lower,
      upper: input.upper,
    });
  if (
    (command === "cardDistributions" || command === "dueForecast") &&
    typeof input?.search === "string"
  )
    return call(command, { search: input.search });
  if (command === "setForecastBacklog" && typeof input?.show === "boolean")
    return call(command, { show: input.show });
  if (
    command === "forecastCardSearch" &&
    typeof input?.search === "string" &&
    safeInteger(input.lower) &&
    safeInteger(input.upper) &&
    input.upper >= input.lower
  )
    return call(command, {
      search: input.search,
      lower: input.lower,
      upper: input.upper,
    });
  if (command === "setGraphInactivePreference" && typeof input?.separate === "boolean")
    return call(command, { separate: input.separate });
  if (!input) return;
  const { days, deckId, includeForecast, startMs, endMs, rating } = input;
  if (
    command === "statistics" &&
    oneOf([7, 30, 365], days) &&
    (includeForecast === undefined || typeof includeForecast === "boolean") &&
    (deckId === undefined || validId(deckId))
  )
    return reads.current(
      (path, { studyTiming }) => {
        if (!studyTiming) throw Error("The scheduler clock is unavailable.");
        return batch.statistics(
          path,
          {
            days,
            deckId,
            includeForecast,
          },
          studyTiming,
        );
      },
      { includeStudyTiming: true },
    );
  if (
    command === "statisticsCards" &&
    safeInteger(startMs) &&
    startMs >= 0 &&
    safeInteger(endMs) &&
    endMs > startMs &&
    endMs - startMs <= 365 * 86400000 &&
    (rating === undefined || oneOf([1, 2, 3, 4], rating)) &&
    (deckId === undefined || validId(deckId))
  )
    return reads.current(
      async (path, { studyTiming }) => {
        if (!studyTiming) throw Error("The scheduler clock is unavailable.");
        const { ids, query } = await batch.statisticsCards(
          path,
          {
            startMs,
            endMs,
            deckId,
            rating,
          },
          studyTiming.cutoff,
        );
        if (query) {
          const matches = new Set(
            await call("browserMatchIds", { mode: "cards", scope: "all", query }),
          );
          if (matches.size === ids.length && ids.every((id) => matches.has(id))) return query;
        }
        return "cid:" + (ids.join(",") || "0");
      },
      { includeStudyTiming: true, includeRevision: true },
    );
}
