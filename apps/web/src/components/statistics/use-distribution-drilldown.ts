import { useLatestAction } from "@orbit/react-hooks";
import { useState } from "react";
import { request } from "../../lib/api";
import type { DistributionSelection } from "./distribution-selection";

export function useDistributionDrilldown(scope: string, browse: (query: string) => void) {
  const [error, setError] = useState("");
  const { change, pending } = useLatestAction<DistributionSelection>(async (selection, signal) => {
    setError("");
    try {
      const query =
        typeof selection === "string"
          ? (scope ? "(" + scope + ") " : "") + selection
          : await request("distributionCardSearch", { search: scope, ...selection }, signal);
      if (!signal.aborted) browse(query);
    } catch (reason) {
      if (!signal.aborted) setError((reason as Error).message);
    }
  });
  return { error, pending, open: change };
}
