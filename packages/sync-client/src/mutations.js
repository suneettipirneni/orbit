// A lane serializes local commands on the same entity. Claims collapse
// repeated submissions only while in flight. Crash-safe deduplication
// belongs to the durable outbox and relay, not this in-memory map.
export function createMutations(onCommit, isClosed) {
  const claims = new Map();
  const lanes = new Map();
  return function mutate(command, input, { id, lane, affects = [], optimistic } = {}) {
    if (id != null && claims.has(id)) return claims.get(id);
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
