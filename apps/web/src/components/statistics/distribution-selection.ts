import type { Commands, GraphCardCounts } from "@orbit/contracts";
import type { Distribution } from "./distribution-series";

export type DistributionSelection =
  | string
  | Omit<Commands["distributionCardSearch"]["input"], "search">;

const stateQuery: Record<keyof GraphCardCounts, string> = {
  newCards: "is:new",
  learn: "is:learn -is:review",
  relearn: "is:learn is:review",
  young: "is:review -is:learn prop:ivl<21",
  mature: "is:review -is:learn prop:ivl>=21",
  suspended: "is:suspended",
  buried: "is:buried",
};
export function stateSelection(key: keyof GraphCardCounts, separate: boolean) {
  return (
    stateQuery[key] +
    (separate && key !== "suspended" && key !== "buried" ? " -is:suspended -is:buried" : "")
  );
}
export function rangeSelection(
  metric: Exclude<Distribution, "states">,
  lower: number,
  upper?: number,
): DistributionSelection {
  if (metric !== "intervals" && metric !== "stability") return { metric, lower, upper };
  const interval = metric === "intervals";
  const property = interval ? "prop:ivl" : "prop:s";
  const bound = (n: number) => (interval ? n : Math.max(0, n - 0.5));
  return (
    (interval ? "is:review " : "") +
    property +
    ">=" +
    bound(lower) +
    (upper === undefined ? "" : " " + property + "<" + bound(upper))
  );
}
