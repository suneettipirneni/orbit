import type { HistoryEvent } from "@orbit/study-sync/shelf";
import { cardKey } from "@orbit/contracts/study-sets";

export type HistoricalChange = HistoryEvent & {
  title?: string;
  id?: string;
  deck?: string;
};
export function category(event: HistoricalChange) {
  if (event.field === "State") return event.after === "Active" ? "Unsuspended" : "Suspended";
  if (event.field.startsWith("Set · ")) return "Study sets";
  return event.field;
}
export type Match = (event: HistoricalChange, steps: number) => boolean;

// Events arrive in chronological order. Count every event for the histogram
// before isolating a bucket. Net changes keep the earliest value and final state.
export function historyPeriod(
  events: HistoricalChange[],
  {
    until,
    duration,
    members,
    setName,
    bucket,
    net,
  }: {
    until: number;
    duration: number;
    members?: ReadonlySet<string>;
    setName: string;
    bucket?: number;
    net: boolean;
  },
) {
  const bins = Array<number>(24).fill(0);
  const period = events.filter((e) => {
    if (e.time > until) return false;
    if (
      members &&
      (e.field.startsWith("Set · ") ? e.field !== "Set · " + setName : !members.has(cardKey(e.ref)))
    )
      return false;
    const index = Math.min(23, Math.floor(((e.time - until + duration) * 24) / duration));
    if (index < 0) return false;
    bins[index]++;
    return bucket === undefined || index === bucket;
  });
  const changes = new Map<string, HistoricalChange>();
  const activity = new Map<string, HistoricalChange[]>();
  const counts = new Map<string, number>();
  for (const row of net ? period : []) {
    const card = cardKey(row.ref);
    const key = card + row.field;
    const events = activity.get(card);
    if (events) events.push(row);
    else activity.set(card, [row]);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    changes.set(key, { ...row, before: changes.get(key)?.before ?? row.before });
  }
  const rows = net
    ? [...changes.values()].filter((e) => e.before !== e.after).sort((a, b) => a.time - b.time)
    : period;
  const start = until - duration + ((bucket ?? 0) * duration) / 24;
  const end = bucket === undefined ? until : start + duration / 24;
  return { bins, period, activity, counts, rows, start, end };
}

// A change to the search or category can reuse the entire period, including
// reversal detection and drill-down counts. Keep its chronological order intact.
export function filterHistory(
  { rows, counts }: ReturnType<typeof historyPeriod>,
  { type, query, matches }: { type: string; query: string; matches?: Match },
) {
  const visible: HistoricalChange[] = [];
  const refs = new Map<string, HistoricalChange["ref"]>();
  if (matches || !query.trim()) {
    for (let i = rows.length - 1; i >= 0; i--) {
      const row = rows[i];
      if (type !== "All" && category(row) !== type) continue;
      const key = cardKey(row.ref);
      if (matches && !matches(row, counts.get(key + row.field) ?? 1)) continue;
      visible.push(row);
      refs.set(key, row.ref);
    }
  }
  return { visible, refs: [...refs.values()] };
}
