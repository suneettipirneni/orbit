// A finished queue says nothing about delivery. The person closing this
// screen may open another device immediately, before the library's usual
// ten-second warning appears. Explain pending work here without waiting
// for an upload, and never claim that the other device has received it.
//
//   local commit -> pending -> ordered echo -> quiet
//                      |
//                offline, paused or needs attention
//
// Counts cover the whole profile. A deck edit made before the first grade
// can still be queued, so avoid claiming that a particular answer is late.
import { syncRecovery, type SyncState } from "@orbit/sync-client";

export const handoffMessages = {
  waiting: "Changes saved here. Let sync finish before switching devices.",
  offline: "Changes saved here. Reconnect to sync before switching devices.",
  paused: "Changes saved here. Resume sync before switching devices.",
  recovery: "Changes saved here. Check sync in the library before switching devices.",
};

export type ReviewHandoff = keyof typeof handoffMessages | null;

export function reviewHandoff(state: SyncState, paused: boolean): ReviewHandoff {
  if (!state.pending) return null;
  if (paused) return "paused";
  if (syncRecovery(state)) return "recovery";
  return state.offline ? "offline" : "waiting";
}
