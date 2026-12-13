import { startTransition, useEffect, useMemo, useState } from "react";
import { pendingRead, readResult } from "./read-result";

export type ReadResult<T> = Awaited<ReturnType<typeof readResult<T>>>;

// Allocate the deferred inside a keyed factory. Otherwise the compiler can
// hoist a zero-argument pendingRead() out of the key-dependent expression.
function createResource<T, Key>(load: (key: Key, signal: AbortSignal) => Promise<T>, key: Key) {
  return { load, key, ...pendingRead<ReadResult<T>>() };
}

// Mount this hook above the boundary that reads source. Refreshes of the same
// resource keep the previous snapshot visible until its replacement is ready.
// Key the boundary by identity when a transition changes the record. This lets
// the new fallback commit so its parent effect can start the read.
export function useAsyncRead<T, Key>(
  load: (key: Key, signal: AbortSignal) => Promise<T>,
  key: Key,
  revision?: unknown,
  {
    enabled = true,
    keepPrevious = false,
  }: { enabled?: boolean; keepPrevious?: boolean | "sameKey" } = {},
) {
  const resource = useMemo(() => createResource(load, key), [load, key]);
  const [snapshot, setSnapshot] = useState<{
    resource: typeof resource;
    result: ReadResult<T>;
    source: Promise<ReadResult<T>>;
  }>();
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    const source = readResult(
      Promise.resolve().then(() => {
        if (signal.aborted) throw signal.reason;
        return resource.load(resource.key, signal);
      }),
    );
    void source.then((result) => {
      if (signal.aborted) return;
      resource.resolve(result);
      // An urgent snapshot commit would interrupt the Suspense reveal.
      startTransition(() => {
        setSnapshot((previous) => ({
          resource,
          result,
          source: previous?.resource === resource ? source : resource.promise,
        }));
      });
    });
    return () => controller.abort();
  }, [resource, revision, enabled]);
  const retain =
    keepPrevious === true || (keepPrevious === "sameKey" && snapshot?.resource.key === key);
  const current = retain || snapshot?.resource === resource ? snapshot : undefined;
  return {
    source: current?.source ?? resource.promise,
    data: current?.result.data,
    error: current?.result.error,
  };
}
