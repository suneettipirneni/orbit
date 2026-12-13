import { useLatestAction } from "@orbit/react-hooks";
import { useState } from "react";
import { request } from "../../../lib/api";
export function useForecastDrilldown(search: string, browse: (query: string) => void) {
  const [error, setError] = useState("");
  const { change, pending } = useLatestAction<{ lower: number; upper: number }>(
    async (selection, signal) => {
      setError("");
      try {
        const query = await request("forecastCardSearch", { search, ...selection }, signal);
        if (!signal.aborted) browse(query);
      } catch (reason) {
        if (!signal.aborted) setError((reason as Error).message);
      }
    },
  );
  return { error, pending, open: (lower: number, upper: number) => change({ lower, upper }) };
}
