import { useSyncExternalStore } from "react";
import { selectSnapshot, type Store } from "../index.ts";

// The compiler retains this reader for the same store and selector.
// Repeated getSnapshot calls must return a stable reference even for projections.
export function useSelection<T, S>(store: Store<T>, select: (value: T) => S) {
  const read = selectSnapshot(store, select);
  return useSyncExternalStore(store.subscribe, read, read);
}
