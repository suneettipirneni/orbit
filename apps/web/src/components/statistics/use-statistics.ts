import {
  startTransition,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from "react";
import type { StatisticsDays, HourlyPeriod, Commands } from "@orbit/contracts";
import { preload } from "../../lib/preload";
import { request } from "../../lib/api";
import { useAsyncRead, readResult } from "@orbit/react-hooks";

function loadReport(input: Commands["statistics"]["input"], signal: AbortSignal) {
  return request("statistics", input, signal);
}
function loadHours(input: Commands["hourlyReviews"]["input"], signal: AbortSignal) {
  return request("hourlyReviews", input, signal);
}
// Keep an in-flight overview alive across short visits to other tabs. A
// hidden library should not start a fresh scan for each edit in the browser.
export function useOutlook(active: boolean, revision: number | string) {
  const [visibleRevision, setRevision] = useState(revision);
  if (active && visibleRevision !== revision) setRevision(revision);
  return useAsyncRead(loadReport, outlookInput, visibleRevision, { reuseOnResume: true });
}
const outlookInput = { days: 7 } as const;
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
    source: preload(readResult(report)),
    forecast: preload(
      readResult(
        deckId === undefined ? forecast("") : report.then((data) => forecast(data.scopeQuery)),
      ),
    ),
  };
}
export type ReportRequest = ReturnType<typeof prepareReport>;

export function useReportNavigation(active: boolean, revision: number) {
  const [report, setReport] = useState<ReportRequest>();
  const controller = useRef<AbortController | null>(null);
  const cancel = useCallback(() => {
    controller.current?.abort();
    controller.current = null;
  }, []);
  function open(days: StatisticsDays, deckId?: number) {
    cancel();
    controller.current = new AbortController();
    const { signal } = controller.current;
    // The last report is already held by the workspace. Reuse its successful
    // history only for the same collection revision, scope and period. The
    // native forecast also reads graph preferences, which change independently.
    const previous =
      report?.revision === revision &&
      report.days === days &&
      report.deckId === deckId &&
      report.source.status === "fulfilled"
        ? report.source.value.data
        : undefined;
    const next =
      report && previous
        ? {
            ...report,
            forecast: preload(
              readResult(request("dueForecast", { search: previous.scopeQuery }, signal)),
            ),
          }
        : prepareReport(days, deckId, revision, signal);
    startTransition(() => setReport(next));
  }
  const refresh = useEffectEvent(open);
  useEffect(() => cancel, [cancel]);
  useEffect(() => {
    if (active && report && revision !== report.revision) refresh(report.days, report.deckId);
  }, [active, revision, report]);
  return { report, open, cancel };
}
