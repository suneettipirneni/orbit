import { readResult } from "@orbit/react-hooks";
import { useContext, useRef, useState } from "react";
import { request } from "../../lib/api";
import { WorkspaceLocation } from "../workspace/workspace-path";

export function useSearchHistory(sessionOnly = false) {
  const recent = useRef<string[]>([]);
  const location = useContext(WorkspaceLocation);
  const [history, setHistory] = useState(() => readResult(Promise.resolve<string[]>([])));
  const pending = useRef(Promise.resolve());
  function load(query?: string) {
    if (sessionOnly) {
      // Historical field values stay out of the persistent Card browser history.
      if (query)
        recent.current = [query, ...recent.current.filter((item) => item !== query)].slice(0, 30);
      setHistory(readResult(Promise.resolve(recent.current)));
      return;
    }
    if (!location) return;
    // A quick recall must see every submitted search, in order.
    const source = readResult(
      pending.current.then(() =>
        request("browserSearchHistory", { profile: location.profile, query }),
      ),
    );
    pending.current = source.then(() => {});
    setHistory(source);
  }
  return { history, load };
}
