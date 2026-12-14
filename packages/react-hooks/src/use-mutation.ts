import { useCallback, useRef, useState, useTransition } from "react";
import type { MutationOptions } from "@orbit/sync-client";
import { useSyncClient } from "./sync-provider";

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
  const run = useCallback(
    (input: I) => {
      const id = ++sequence.current;
      const task = client.mutate(command, input, options);
      start(async () => {
        setError(undefined);
        try {
          await task;
        } catch (reason) {
          if (id === sequence.current) setError(() => reason);
        }
      });
      return task;
    },
    [client, command, options],
  );
  return { run, pending, error };
}
