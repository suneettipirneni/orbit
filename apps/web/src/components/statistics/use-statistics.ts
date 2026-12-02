import { useEffect, useState } from "react";
import type { StatisticsDays, HourlyPeriod } from "@orbit/contracts";
import { request } from "../../lib/api";

const loadReport = (days: StatisticsDays, deckId: number | undefined) =>
  request("statistics", { days, deckId });
const loadHours = (days: HourlyPeriod, search: string) =>
  request("hourlyReviews", { days, search });

function useStatisticsQuery<T, Days extends number, Scope>(
  load: (days: Days, scope: Scope) => Promise<T>,
  days: Days,
  scope: Scope,
  revision: number,
): { data?: T; error?: string } {
  const [result, setResult] = useState<{ days: Days; scope: Scope; data?: T; error?: string }>();
  useEffect(() => {
    let current = true;
    load(days, scope).then(
      (data) => {
        if (current) setResult({ days, scope, data });
      },
      (e: Error) => {
        if (current) setResult({ days, scope, error: e.message });
      },
    );
    return () => {
      current = false;
    };
  }, [load, days, scope, revision]);
  return result?.days === days && result.scope === scope ? result : {};
}

export function useStatistics(days: StatisticsDays, deckId: number | undefined, revision: number) {
  return useStatisticsQuery(loadReport, days, deckId, revision);
}
export function useHourlyReviews(days: HourlyPeriod, search: string, revision: number) {
  return useStatisticsQuery(loadHours, days, search, revision);
}
