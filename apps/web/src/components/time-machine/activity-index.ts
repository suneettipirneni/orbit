import type { Commands, TimeRange } from "@orbit/contracts";

type Activity = Commands["timeMachine"]["output"]["activity"];

// The collection returns one count per timestamp in ascending order.
// Reuse cumulative counts across drag events and calendar edits.
export function indexActivity(rows: Activity) {
  const totals = new Float64Array(rows.length + 1);
  for (let i = 0; i < rows.length; i++) totals[i + 1] = totals[i] + rows[i].count;

  function lowerBound(time: number) {
    let lo = 0,
      hi = rows.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (rows[mid].time < time) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  function selection(range: TimeRange, scope?: TimeRange) {
    const from = Math.max(range.from, scope?.from ?? range.from);
    const to = Math.min(range.to, scope?.to ?? range.to);
    const first = lowerBound(from);
    // Both endpoints include the specified millisecond.
    const end = lowerBound(Math.max(scope?.from ?? -Infinity, Math.floor(to) + 1));
    const next = rows[end]?.time;
    return {
      events: first < end ? totals[end] - totals[first] : 0,
      previous: end - first >= 2 ? rows[end - 2].time : undefined,
      next:
        next !== undefined && (!scope || (next >= scope.from && next <= scope.to))
          ? next
          : undefined,
    };
  }

  function histogram(from: number, to: number, bars: number) {
    const bins = Array<number>(bars).fill(0);
    const span = Math.max(1, to - from);
    for (let i = lowerBound(from); i < rows.length && rows[i].time <= to; i++) {
      const { time, count } = rows[i];
      bins[Math.min(bars - 1, Math.floor(((time - from) / span) * bars))] += count;
    }
    return bins;
  }

  function recordedDays() {
    const days = new Set<string>();
    // Jump to the next local midnight, including on days with a DST change.
    for (let i = 0; i < rows.length;) {
      const date = new Date(rows[i].time);
      days.add(date.toDateString());
      const midnight = date.setHours(24, 0, 0, 0);
      i = midnight > rows[i].time ? lowerBound(midnight) : i + 1;
    }
    return days;
  }
  return { selection, histogram, recordedDays };
}

export type ActivityIndex = ReturnType<typeof indexActivity>;
