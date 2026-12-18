import type { LiveQuery } from "./types.ts";

// Each input describes a local read. The combined view owns one cache
// entry: a commit touching several inputs starts one read and publishes
// one snapshot. An edit racing that read retries the entire view.
//
//    source A ---+
//                +--> select(a, b) --> one React snapshot
//    source B ---+
//
// Use the client's ordered commit feed for these reads. Individual source
// subscriptions belong to standalone queries, not to this snapshot.
type Read<T> = Pick<LiveQuery<T>, "dependencies" | "load">;
export function defineView<T extends readonly unknown[], Result>(
  key: string,
  inputs: { [I in keyof T]: Read<T[I]> },
  select: (...values: T) => Result,
): Pick<LiveQuery<Result>, "key" | "dependencies" | "load"> {
  const dependencies = new Set(inputs.flatMap((input) => input.dependencies ?? []));
  return {
    key,
    dependencies: [...dependencies],
    async load(signal) {
      // Array.map forgets tuple positions. Promise.all preserves input order.
      const values = await Promise.all(inputs.map((input) => input.load(signal)));
      return select(...(values as unknown as T));
    },
  };
}
