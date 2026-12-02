import type { CoreCollection } from "@orbit/anki-core";
import type { Commands, ReviewHour } from "@orbit/contracts";

type HourGroups = Record<"oneMonth" | "threeMonths" | "oneYear" | "allTime", ReviewHour[]>;

export async function hourlyReviews(
  core: CoreCollection,
  { search, days }: Commands["hourlyReviews"]["input"],
) {
  // Graphs loads one extra day of revlog for a bounded request. The native
  // month/quarter/year buckets apply their own cutoffs. For Orbit's week view,
  // request exactly seven days of entries and take the entire loaded window.
  const graphs = await core.invokeAsync<{ hours: HourGroups }>("Graphs", {
    search,
    days: days === 7 ? 6 : days,
  });
  const key = (
    { 0: "allTime", 7: "allTime", 30: "oneMonth", 90: "threeMonths", 365: "oneYear" } as const
  )[days];
  return graphs.hours[key];
}
