import type { CardDistributions, GraphCardCounts, Histogram } from "@orbit/contracts";

import { rangeSelection, stateSelection } from "./distribution-selection";

const names = {
  states: "Card state",
  intervals: "Review interval",
  ease: "Ease",
  stability: "FSRS stability",
  difficulty: "FSRS difficulty",
  retrievability: "FSRS retrievability",
};
export type Distribution = keyof typeof names;
export function distributionChoices(data: CardDistributions) {
  return (Object.keys(names) as Distribution[])
    .filter((key) => {
      if (key === "states" || key === "intervals") return true;
      if (key === "ease") return !data.fsrs || Object.keys(data.ease).length > 0;
      return data.fsrs || Object.keys(data[key]).length > 0;
    })
    .map((value) => ({ value, label: names[value] }));
}
const states: Record<keyof GraphCardCounts, string> = {
  newCards: "New",
  learn: "Learning",
  relearn: "Relearning",
  young: "Young",
  mature: "Mature",
  suspended: "Suspended",
  buried: "Buried",
};
function bucketCounts(
  view: Exclude<Distribution, "states">,
  data: Histogram,
  starts: number[],
  labels: string[],
) {
  const rows = labels.map((label, i) => ({
    label,
    count: 0,
    selection: rangeSelection(view, starts[i], starts[i + 1]),
  }));
  for (const [value, count] of Object.entries(data)) {
    const i = starts.findLastIndex((start) => Number(value) >= start);
    if (i >= 0) rows[i].count += count;
  }
  return rows;
}
export function distributionRows(data: CardDistributions, view: Distribution, separate: boolean) {
  if (view === "states") {
    const counts = separate ? data.cardCounts.excludingInactive : data.cardCounts.includingInactive;
    return (Object.keys(states) as (keyof GraphCardCounts)[])
      .filter((key) => separate || (key !== "suspended" && key !== "buried"))
      .map((key) => ({
        label: states[key],
        count: counts[key],
        selection: stateSelection(key, separate),
      }));
  }
  if (view === "intervals" || view === "stability")
    return bucketCounts(
      view,
      data[view],
      [0, 2, 7, 21, 90, 365],
      ["0–1 day", "2–6 days", "7–20 days", "21–89 days", "90–364 days", "365+ days"],
    );
  if (view === "ease")
    return bucketCounts(
      view,
      data.ease,
      [0, 150, 200, 250, 300],
      ["Under 150%", "150–199%", "200–249%", "250–299%", "300% or more"],
    );
  return bucketCounts(
    view,
    data[view],
    [0, 20, 40, 60, 80],
    ["Under 20%", "20–39%", "40–59%", "60–79%", "80–100%"],
  );
}
