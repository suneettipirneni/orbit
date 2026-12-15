// A definition is inert. Sharing it between screens, hosts, or profiles
// must never share a promise, cached value, or pending write. The client
// scoped to the open profile owns all three.
//
//   key: ["list"]  ----> cache entry -----+
//   key: ["item", 7] --> cache entry -----+-- listen to topic
//                                               ^
//   local command -> durable receipt ------------+
//   remote change -> committed replay -----------+
//
// The local lane controls which command starts next. Only the relay can
// order commands from different devices or decide a version conflict.

import type { LiveQuery } from "./queries/types.ts";

export type QueryKey = readonly (string | number | boolean | null)[];
export type QueryGroupOptions = {
  /** Dependency name published by the collection owner. */
  topic: string;
  /** Other commits that change this view, e.g. a rename changes a list. */
  observes?: readonly string[];
  /** Additional views affected by a successful local write. */
  affects?: readonly string[];
  /** Default to one lane. Use independent lanes only for independent writes. */
  order?: "serial" | "byKey" | "parallel";
};

// JSON tuples preserve boundaries and distinguish 7 from "7". Reject keys
// that would silently collapse into another entry (NaN becomes null, and
// large numeric IDs can round to an adjacent record). Use strings for i64s.
function identity(topic: string, key: QueryKey) {
  for (const part of key) {
    if (part === null || typeof part === "string" || typeof part === "boolean") continue;
    if (!Number.isSafeInteger(part)) throw Error("Use strings or safe integers in query keys.");
  }
  return JSON.stringify([topic, ...key]);
}

export function defineQueryGroup<const P extends QueryGroupOptions>(policy: P) {
  const { topic, order = "serial" } = policy;
  if (!topic.trim()) throw Error("A query group needs a change topic.");
  const dependencies = Object.freeze([...new Set([topic, ...(policy.observes ?? [])])]);
  const affects = Object.freeze([...new Set([topic, ...(policy.affects ?? [])])]);
  return {
    topic,
    queryOptions<T>({
      key,
      ...query
    }: Omit<LiveQuery<T>, "key" | "dependencies"> & { key: QueryKey }): LiveQuery<T> {
      return { ...query, key: identity(topic, key), dependencies };
    },
    mutationOptions(...args: P extends { order: "byKey" } ? [key: QueryKey] : []) {
      const [key]: readonly QueryKey[] = args;
      if (order === "byKey" && !key?.length) throw Error("A per-record write needs a key.");
      const lane = order === "parallel" ? undefined : identity(topic, key ?? []);
      return { lane, affects };
    },
  };
}
