// This is the boundary between imperative writes and snapshot readers.
// Publication stores the new reference before notifying anyone. A listener
// can therefore read synchronously, and a render that started earlier can
// recheck the same source before committing. Treat every published value
// as immutable since in-place changes are invisible to Object.is.
//
// Wrap each subscription separately so two registrations of the same
// callback can be removed independently, in either order.

/**
 * A store holds one current value, called its snapshot. A notification
 * means “read again”. This lets React compare snapshots synchronously
 * even if multiple edits finished before it could render.
 */
export interface Store<T> {
  /** Notifications carry no data. Read the current snapshot synchronously. */
  subscribe(listener: () => void): () => void;
  /** Stable by reference until a change. For resources await ready first. */
  getSnapshot(): T;
}

export type WritableStore<T> = ReturnType<typeof store<T>>;

export function store<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => value,
    subscribe(callback: () => void) {
      const listener = () => callback();
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    get observed() {
      return listeners.size > 0;
    },
    publish(next: T) {
      if (Object.is(value, next)) return;
      value = next;
      listeners.forEach((listener) => listener());
    },
    clear() {
      listeners.clear();
    },
  };
}

// Cache a projection per consumer, including selectors that allocate objects.
export function selectSnapshot<T, S>(source: Store<T>, select: (value: T) => S) {
  let cache: { input: T; value: S } | undefined;
  return () => {
    const input = source.getSnapshot();
    if (!cache || !Object.is(input, cache.input)) cache = { input, value: select(input) };
    return cache.value;
  };
}
