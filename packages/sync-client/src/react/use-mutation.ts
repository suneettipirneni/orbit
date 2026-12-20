// Three lifetimes overlap here. The optimistic projection runs during
// the event, pending spans the local command, and network convergence can
// happen later even if this component unmounts. Start the command before
// entering the transition so a deferred render cannot delay the edit.
//
// Two commands on different entities can finish out of order. The sequence
// number protects the error displayed by this particular control. Every
// caller still receives its own task and can handle its own failure.

import { useRef, useState, useTransition } from "react";
import type { MutationOptions } from "../index.ts";
import { useSyncClient } from "./sync-provider.ts";

// The imperative client owns command ordering and deduplication. React only
// tracks the Action and presents the latest submission's local error.
export function useMutation<I, O>(
  command: (input: I) => Promise<O>,
  options?: MutationOptions<I, O>,
) {
  const client = useSyncClient();
  const [pending, start] = useTransition();
  const [error, setError] = useState<unknown>();
  const sequence = useRef(0);
  function run(input: I) {
    const id = ++sequence.current;
    const task = client.mutate(command, input, options);
    start(async () => {
      setError(undefined);
      try {
        await task;
      } catch (reason) {
        const failure = reason;
        if (id === sequence.current) setError(() => failure);
      }
    });
    return task;
  }
  return { run, pending, error };
}
