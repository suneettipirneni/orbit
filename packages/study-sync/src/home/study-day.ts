export type ReviewTotals = { ratings: number[]; milliseconds: number };
export type Day = { date: number; ratings: number[]; seconds: number };

// Anki owns the rollover hour and returns Unix seconds. Calendar arithmetic
// keeps each local boundary at that hour across 23- and 25-hour study days.
export function studyBoundaries(cutoff: number, days: number) {
  return Array.from({ length: days + 1 }, (_, i) => {
    const date = new Date(cutoff * 1000);
    return date.setDate(date.getDate() + i - days);
  });
}

export function reviewDay(date: number, totals: ReviewTotals): Day {
  return { date, ratings: totals.ratings, seconds: Math.trunc(totals.milliseconds / 1000) };
}
