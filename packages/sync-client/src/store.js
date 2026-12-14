// Share one immutable snapshot between notifications. A subscriber can
// synchronously read the new value, including during a React render.
export function store(initial) {
  let value = initial;
  const listeners = new Set();
  return {
    getSnapshot: () => value,
    subscribe(callback) {
      const listener = () => callback();
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    get observed() {
      return listeners.size > 0;
    },
    publish(next) {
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
export function selectSnapshot(source, select) {
  let cache;
  return () => {
    const input = source.getSnapshot();
    if (!cache || !Object.is(input, cache.input)) cache = { input, value: select(input) };
    return cache.value;
  };
}
