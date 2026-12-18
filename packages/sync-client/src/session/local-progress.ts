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

import type { SyncAdapter, SyncCounts as Counts, SyncPage, SyncState } from "./types.ts";
import type { WritableStore } from "../store.ts";

// Unpaired profiles stay at this snapshot. Reusing its identity also
// means confirming the default mode doesn't trigger a React render.
export const localOnlyState: SyncState = Object.freeze({
  cursor: 0,
  pending: 0,
  conflicts: 0,
  offline: false,
  lastSync: 0,
});

// A local count can outrun a transport response on the way back across
// the bridge. Only an ordered echo (a later cursor) can retire saved work.
function older(candidate: Counts, current: Counts) {
  return (
    candidate.cursor < current.cursor ||
    (candidate.cursor === current.cursor && candidate.pending < current.pending)
  );
}

// Both local reads and conflict decisions cross an asynchronous bridge.
// At an unchanged cursor, the pending count can only grow. When both
// numbers tie and another snapshot arrived in between, keep the one
// already on screen. There is no proof the late reply is newer.
//
//   start comparison      cursor 8, pending 0
//   commit decision       cursor 8, pending 1  ---- delayed receipt ----+
//   receive ordered echo  cursor 9, pending 0                          |
//   show saved state      cursor 9, pending 0  <--- ignore older counts +
export function publishLocalCounts(
  status: WritableStore<SyncState>,
  initial: SyncState,
  next: Counts,
) {
  const current = status.getSnapshot();
  if (older(next, current) || (current !== initial && !older(current, next))) return;
  if ((Object.keys(next) as (keyof Counts)[]).every((key) => current[key] === next[key])) return;
  status.publish(Object.freeze({ ...current, ...next }));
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

  async function refresh(requireLink = false) {
    if (!adapter.local) {
      if (requireLink) throw Error("Profile discovery needs a local status reader.");
      return;
    }
    cancel();
    const reading = generation;
    const initial = status.getSnapshot();
    try {
      const local = await adapter.local();
      if (local === null) return false;
      if (reading !== generation) return true;
      publishLocalCounts(status, initial, counts(local));
      return true;
    } catch (error) {
      // A failed discovery tells us nothing about the profile. The
      // session may retry it. Ordinary count refreshes are best effort
      // and must never turn a successful save into a failed one.
      if (requireLink) throw error;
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
    received(
      page: SyncPage,
      { dirty, progressChanged }: { dirty: boolean; progressChanged: boolean },
    ) {
      // A local write or a different session's echo can commit after
      // this request started. Keep any newer count read in flight.
      if (!dirty && !progressChanged) cancel();
      const current = status.getSnapshot();
      // A file can finish at the same cursor as an earlier idle poll.
      // If another session signaled during that poll, let the local read
      // supply the counts. Otherwise a delayed idle response can put an
      // already downloaded file back on the progress indicator.
      const stale =
        scope === "collection"
          ? older(page, current)
          : page.cursor < current.cursor ||
            (progressChanged && !page.changed && page.cursor === current.cursor);
      return counts(stale ? current : page);
    },
  };
}
