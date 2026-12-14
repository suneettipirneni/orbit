// A local count can outrun a transport response on the way back across
// the bridge. Only an ordered echo (a later cursor) can retire saved work.
function older(candidate, current) {
  return (
    candidate.cursor < current.cursor ||
    (candidate.cursor === current.cursor && candidate.pending < current.pending)
  );
}

export function localProgress(status, adapter, scope) {
  let generation = 0,
    timer;

  function cancel() {
    ++generation;
    clearTimeout(timer);
    timer = undefined;
  }

  function counts(page) {
    const { cursor, pending, conflicts } = page;
    return scope === "media"
      ? {
          cursor,
          pending,
          conflicts,
          receiving: page.receiving ?? 0,
          seedRemaining: page.seedRemaining ?? 0,
        }
      : { cursor, pending, conflicts };
  }

  async function refresh() {
    if (!adapter.local) return;
    cancel();
    const reading = generation;
    const initial = status.getSnapshot();
    try {
      const local = await adapter.local();
      if (!local || reading !== generation) return;
      const current = status.getSnapshot();
      // A newer receipt may already have resolved a conflict at this
      // cursor. Never replace it with a stale local read.
      if (older(local, current) || (current !== initial && !older(current, local))) return;
      const next = counts(local);
      if (Object.keys(next).every((key) => current[key] === next[key])) return;
      status.publish(Object.freeze({ ...current, ...next }));
    } catch {
      // Transport owns error reporting. A status read must never fail a save.
    }
  }

  return {
    refresh,
    cancel,
    written() {
      if (!adapter.local) return;
      if (status.getSnapshot().offline) void refresh();
      // Let a healthy exchange supply its own counts. A fixed trailing
      // check covers a stalled connection even during continuous edits.
      else if (scope === "collection") timer ??= setTimeout(refresh, 100);
    },
    received(page, dirty) {
      // Writes made after the request started might be absent from the
      // response. Keep their scheduled read and prefer newer local counts.
      if (!dirty) cancel();
      const current = status.getSnapshot();
      return counts(scope === "collection" && older(page, current) ? current : page);
    },
  };
}
