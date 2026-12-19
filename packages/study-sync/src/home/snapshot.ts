import type { Home } from "./query.ts";

// Clock ticks and grades bring fresh JSON across the native bridge.
// Preserve unchanged branches so memoized deck rows and cover subscribers
// don't all render again when one count changes. Compare every own field,
// including scheduler fields not currently displayed by the app.
function share<T>(previous: T, next: T): T {
  if (
    previous === next ||
    !previous ||
    !next ||
    typeof previous !== "object" ||
    typeof next !== "object"
  )
    return next;
  if (Array.isArray(previous) !== Array.isArray(next)) return next;
  const keys = Object.keys(next) as (keyof T)[];
  let same = keys.length === Object.keys(previous).length;
  let result: T = next;
  for (const key of keys) {
    if (!Object.hasOwn(previous, key)) {
      same = false;
      continue;
    }
    const value = share(previous[key], next[key]);
    if (value !== previous[key]) same = false;
    if (value !== next[key]) {
      if (result === next) result = Array.isArray(next) ? (next.slice() as T) : { ...next };
      result[key] = value;
    }
  }
  return same ? previous : result;
}

export function homeSnapshots() {
  let previous: Home | undefined;
  return (next: Home) => {
    previous = previous ? share(previous, next) : next;
    return previous;
  };
}
