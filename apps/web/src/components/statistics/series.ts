import type { Ratings, StudyDay } from "@orbit/contracts";
export const ratings = ["Again", "Hard", "Good", "Easy"];
export const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);
export function totals(days: StudyDay[], key: "answers" | "milliseconds"): Ratings {
  const values: Ratings = [0, 0, 0, 0];
  for (const d of days) for (let i = 0; i < 4; i++) values[i] += d[key][i];
  return values;
}
export const number = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 1 });
export const percent = (n: number, total: number) =>
  total ? number((n / total) * 100) + "%" : "—";
export function duration(ms: number) {
  if (!ms) return "0 s";
  if (ms < 60000) return number(ms / 1000) + " s";
  const m = Math.floor(ms / 60000);
  return m < 60 ? m + " min" : Math.floor(m / 60) + " h " + (m % 60) + " min";
}
export function dateLabel(
  iso: string,
  options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" },
) {
  return new Date(iso + "T12:00:00").toLocaleDateString(undefined, options);
}
