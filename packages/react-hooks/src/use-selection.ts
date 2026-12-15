import { useMemo, useSyncExternalStore } from "react";
import { selectSnapshot, type Store } from "@orbit/sync-client";

// Memoize per render so concurrent renders never modify each other's selection.
// Repeated getSnapshot calls must return a stable reference even for projections.
export function useSelection<T, S>(store: Store<T>, select: (value: T) => S) {
  const read = useMemo(() => selectSnapshot(store, select), [store, select]);
  return useSyncExternalStore(store.subscribe, read, read);
}
