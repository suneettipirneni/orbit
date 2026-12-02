import { useContext, useRef, useState } from "react";
import { request } from "../../lib/api";
import { WorkspaceLocation } from "../workspace/workspace-path";

type History = { entries: string[] } | { error: string };

export function useSearchHistory() {
  const location = useContext(WorkspaceLocation);
  const [history, setHistory] = useState<History>();
  const pending = useRef(Promise.resolve());
  function load(query?: string) {
    if (!location) return;
    // A quick recall must see searches in submission order, even across slow requests.
    pending.current = pending.current.then(async () => {
      try {
        const entries = await request("browserSearchHistory", { profile: location.profile, query });
        setHistory({ entries });
      } catch (error) {
        setHistory({
          error: error instanceof Error ? error.message : "Could not load recent searches.",
        });
      }
    });
  }
  return { history, load };
}
