import { useEffect, useEffectEvent, useState } from "react";
import { request } from "../../../lib/api";
export function useForecastDrilldown(search: string, browse: (query: string) => void) {
  const [selection, setSelection] = useState<{ lower: number; upper: number }>();
  const [error, setError] = useState("");
  const navigate = useEffectEvent(browse);
  useEffect(() => {
    if (!selection) return;
    let current = true;
    request("forecastCardSearch", { search, ...selection }).then(
      (query) => {
        if (current) navigate(query);
      },
      (reason: Error) => {
        if (current) {
          setError(reason.message);
          setSelection(undefined);
        }
      },
    );
    return () => {
      current = false;
    };
  }, [search, selection]);
  return {
    error,
    pending: !!selection,
    open(lower: number, upper: number) {
      setError("");
      setSelection({ lower, upper });
    },
  };
}
