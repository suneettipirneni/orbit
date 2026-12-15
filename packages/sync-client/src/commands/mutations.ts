// There are two independent ways for submissions to overlap. A double tap
// on the same action should share its result (id). Two distinct edits of
// the same card need separate results in submission order (lane).
//
//   submit A    project A --> command A --> settle A --+
//   submit B       project B                           +--> command B
//   submit C          project C --> command C  (different lane)
//
// Only command execution waits on a predecessor. Its failure still reaches
// its own caller, while the next edit is allowed to run. The identity check
// in finally prevents A from removing B's place at the tail of the lane.

import type { MutationOptions } from "../types.ts";

// Claims expire when the local command settles. A lost local reply
// requires a durable command receipt (see receipt.ts). After upload the
// relay independently deduplicates the encrypted operation ID.
export function createMutations(
  onCommit: (keys: readonly string[]) => void,
  isClosed: () => boolean,
) {
  const claims = new Map<string, Promise<unknown>>();
  const lanes = new Map<string, Promise<unknown>>();
  return function mutate<I, O>(
    command: (input: I) => Promise<O> | O,
    input: I,
    { id, lane, affects = [], optimistic }: MutationOptions<I, O> = {},
  ): Promise<O> {
    // An action ID belongs to one command and therefore one receipt type.
    const existing = id == null ? undefined : claims.get(id);
    if (existing) return existing as Promise<O>;
    const settle = optimistic?.(input);
    const previous = lane == null ? undefined : lanes.get(lane);
    const result = Promise.resolve(previous)
      .catch(() => {})
      .then(() => command(input))
      .then(
        (receipt) => {
          if (!isClosed()) {
            settle?.(receipt);
            onCommit(affects);
          }
          return receipt;
        },
        (error) => {
          if (!isClosed()) settle?.();
          throw error;
        },
      )
      .finally(() => {
        if (id != null) claims.delete(id);
        if (lane != null && lanes.get(lane) === result) lanes.delete(lane);
      });
    if (id != null) claims.set(id, result);
    if (lane != null) lanes.set(lane, result);
    return result;
  };
}
