import { startTransition, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import type { StatisticsDays, HourlyPeriod, Commands } from "@orbit/contracts";
import { request } from "../../lib/api";
import { useAsyncRead, readResult } from "@orbit/react-hooks";

function loadReport(input: Commands["statistics"]["input"], signal: AbortSignal) {
  return request("statistics", input, signal);
}
function loadHours(input: Commands["hourlyReviews"]["input"], signal: AbortSignal) {
  return request("hourlyReviews", input, signal);
}
export function useStatistics(days: StatisticsDays, deckId: number | undefined, revision: number) {
  const input = useMemo(() => ({ days, deckId }), [days, deckId]);
  return useAsyncRead(loadReport, input, revision);
}
export function useHourlyReviews(days: HourlyPeriod, search: string, revision: number) {
  const input = useMemo(() => ({ days, search }), [days, search]);
  return useAsyncRead(loadHours, input, revision, { keepPrevious: true });
}

// Start at navigation intent, in parallel with the Statistics chunk. For a
// scoped forecast the server first resolves the deck and its descendants.
function prepareReport(
  days: StatisticsDays,
  deckId: number | undefined,
  revision: number,
  signal: AbortSignal,
) {
  // This screen reads the full native forecast below. Only the deck library
  // needs the 30-day summary, which would scan the same cards a second time.
  const report = loadReport({ days, deckId, includeForecast: false }, signal);
  const forecast = (search: string) => request("dueForecast", { search }, signal);
  return {
    days,
    deckId,
    revision,
    source: readResult(report),
    forecast: readResult(
      deckId === undefined ? forecast("") : report.then((data) => forecast(data.scopeQuery)),
    ),
  };
}
export type ReportRequest = ReturnType<typeof prepareReport>;

export function useReportNavigation(active: boolean, revision: number) {
  const [report, setReport] = useState<ReportRequest>();
  const controller = useRef<AbortController | null>(null);
  function cancel() {
    controller.current?.abort();
    controller.current = null;
  }
  function open(days: StatisticsDays, deckId?: number) {
    cancel();
    controller.current = new AbortController();
    const next = prepareReport(days, deckId, revision, controller.current.signal);
    startTransition(() => setReport(next));
  }
  const refresh = useEffectEvent(open);
  useEffect(() => cancel, []);
  useEffect(() => {
    if (active && report && revision !== report.revision) refresh(report.days, report.deckId);
  }, [active, revision, report]);
  return { report, open, cancel };
}
