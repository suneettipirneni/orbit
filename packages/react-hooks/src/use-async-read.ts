import { startTransition, useEffect, useEffectEvent, useState } from "react";
import { pendingRead, readResult } from "./read-result";

export type ReadResult<T> = Awaited<ReturnType<typeof readResult<T>>>;

// Compare flat request inputs by value. Nested objects and non-record
// keys (such as sets) retain their identity. A compiler cache miss must
// never restart the read on the render that receives its result.
function sameKey(a: unknown, b: unknown) {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((item, i) => Object.is(item, b[i]));
  if (!isRecord(a) || !isRecord(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && Object.is(a[key], b[key]))
  );
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype;
}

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
    delayMs = 0,
    keepPrevious = false,
    initial,
    provided,
    reuseOnResume = false,
  }: {
    enabled?: boolean;
    /** Wait for edits to settle before starting a new read. */
    delayMs?: number;
    keepPrevious?: boolean | "sameKey";
    initial?: Promise<ReadResult<T>>;
    /** Read already started by the caller for this exact key and revision. */
    provided?: Promise<ReadResult<T>>;
    reuseOnResume?: boolean;
  } = {},
) {
  // The pending promise belongs to this exact read. It must survive the
  // state update that delivers the result, even if the compiler opts out
  // of caching a render. Replace it only when the caller switches reads.
  const [resource, replaceResource] = useState(() => createResource(load, key));
  if (resource.load !== load || !sameKey(resource.key, key)) {
    replaceResource(createResource(load, key));
  }
  // A caller can start the first read alongside a window or screen import.
  // Never reuse that promise after a key, loader or revision change.
  const [seed] = useState(() => initial && { resource, revision, source: initial });
  const preloaded =
    provided ??
    (seed?.resource === resource && Object.is(seed.revision, revision) ? seed.source : undefined);
  const [snapshot, setSnapshot] = useState<{
    resource: typeof resource;
    revision: unknown;
    result: ReadResult<T>;
    source: Promise<ReadResult<T>>;
  }>();
  const isCurrent = useEffectEvent(
    () =>
      snapshot?.resource === resource &&
      Object.is(snapshot.revision, revision) &&
      snapshot.result.error === undefined,
  );
  useEffect(() => {
    // Activity reconnects effects when a hidden screen returns. Only opt in
    // for data whose revision covers all changes while the screen is hidden.
    if (!enabled || (reuseOnResume && isCurrent())) return;
    const controller = new AbortController();
    const { signal } = controller;
    function start() {
      const source =
        preloaded ??
        readResult(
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
            revision,
            result,
            source: previous?.resource === resource || preloaded ? source : resource.promise,
          }));
        });
      });
    }
    const timer = !preloaded && delayMs > 0 ? setTimeout(start, delayMs) : undefined;
    if (timer === undefined) start();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [resource, revision, enabled, preloaded, reuseOnResume, delayMs]);
  const retain =
    keepPrevious === true || (keepPrevious === "sameKey" && sameKey(snapshot?.resource.key, key));
  const current = retain || snapshot?.resource === resource ? snapshot : undefined;
  return {
    source: current?.source ?? preloaded ?? resource.promise,
    // Callers retaining a snapshot must use the same key comparison as
    // the loader. A new object with identical fields still owns this read.
    isPreviousData:
      !!current && (current.resource !== resource || !Object.is(current.revision, revision)),
    data: current?.result.data,
    error: current?.result.error,
  };
}
