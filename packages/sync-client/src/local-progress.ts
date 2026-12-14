// The bridge delivers measurements asynchronously. A response can be
// accurate when taken and obsolete by the time it reaches the UI.
//
//   exchange starts    cursor 42, pending 1
//   offline grade      cursor 42, pending 2   <-- local read returns first
//   old reply arrives  cursor 42, pending 1   <-- ignore the apparent drop
//   ordered echo       cursor 43, pending 1   <-- retirement is now possible
//
// Generation invalidates outstanding local reads. Cursor and pending count
// order the remaining samples against transport replies. Neither clock
// time nor promise completion order establishes which state is newer.

import type { SyncAdapter, SyncPage, SyncState } from "./types.ts";
import type { WritableStore } from "./store.ts";

type Counts = Pick<SyncPage, "cursor" | "pending" | "conflicts" | "receiving" | "seedRemaining">;

// A local count can outrun a transport response on the way back across
// the bridge. Only an ordered echo (a later cursor) can retire saved work.
function older(candidate: Counts, current: Counts) {
  return (
    candidate.cursor < current.cursor ||
    (candidate.cursor === current.cursor && candidate.pending < current.pending)
  );
}

export function localProgress(
  status: WritableStore<SyncState>,
  adapter: SyncAdapter,
  scope: "media" | "collection",
) {
  let generation = 0,
    timer: ReturnType<typeof setTimeout> | undefined;

  function cancel() {
    ++generation;
    clearTimeout(timer);
    timer = undefined;
  }

  function counts(page: Counts): Counts {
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
      if ((Object.keys(next) as (keyof Counts)[]).every((key) => current[key] === next[key]))
        return;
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
    received(page: SyncPage, dirty: boolean) {
      // Writes made after the request started might be absent from the
      // response. Keep their scheduled read and prefer newer local counts.
      if (!dirty) cancel();
      const current = status.getSnapshot();
      return counts(scope === "collection" && older(page, current) ? current : page);
    },
  };
}
