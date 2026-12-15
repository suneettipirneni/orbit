// A channel needs one decision after each request. This module knows
// how long to wait and whether a local edit can shorten that wait.
// The channel owns the actual timer, cancellation and host calls.
//
//    saved work left   -> run again without waiting
//    fully caught up   -> let the server hold a poll open
//    unreliable link   -> increasingly long delays with jitter
//    outdated server   -> check once a minute for an upgrade
//    needs user action -> no request until an explicit retry

import type { SyncPage, SyncRecovery } from "./types.ts";

const immediate = { delay: 0, wait: false };
const idlePoll = { delay: 20, wait: true };
const serverUpgrade = { delay: 60_000, wait: false };

export function createSchedule() {
  let failures = 0;
  let blocked = false;

  return {
    get blocked() {
      return blocked;
    },
    // Saving more grades while offline says nothing about connectivity.
    // An online event or explicit retry can shorten a network delay.
    canWake(reconnect: boolean) {
      return !blocked && (!failures || reconnect);
    },
    retry() {
      blocked = false;
    },
    failed() {
      failures++;
      // Spread out clients reconnecting after the same outage.
      const delay = Math.min(60_000, 500 * 2 ** Math.min(failures, 7));
      return { delay: delay * (0.75 + Math.random() / 2), wait: false };
    },
    received(page: SyncPage, recovery: SyncRecovery | undefined, pending: number, dirty: boolean) {
      if (!page.interrupted) failures = 0;
      if (recovery) {
        if (recovery.updateRequired === "server") {
          failures = 1;
          return serverUpgrade;
        }
        blocked = true;
        return immediate;
      }
      return dirty || page.interrupted || page.more || pending > 0 ? immediate : idlePoll;
    },
  };
}
