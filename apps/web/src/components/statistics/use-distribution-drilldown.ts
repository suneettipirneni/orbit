import { useEffect, useEffectEvent, useState } from "react";
import { request } from "../../lib/api";
import type { DistributionSelection } from "./distribution-selection";

export function useDistributionDrilldown(scope: string, browse: (query: string) => void) {
  const [pending, setPending] = useState<Exclude<DistributionSelection, string>>();
  const [error, setError] = useState("");
  const navigate = useEffectEvent(browse);
  useEffect(() => {
    if (!pending) return;
    let current = true;
    request("distributionCardSearch", { search: scope, ...pending }).then(
      (query) => {
        if (current) navigate(query);
      },
      (reason: Error) => {
        if (current) {
          setError(reason.message);
          setPending(undefined);
        }
      },
    );
    return () => {
      current = false;
    };
  }, [pending, scope]);
  function open(selection: DistributionSelection) {
    setError("");
    if (typeof selection === "string") browse((scope ? "(" + scope + ") " : "") + selection);
    else setPending(selection);
  }
  return { open, error, pending: !!pending };
}
