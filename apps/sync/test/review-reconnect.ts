// Measure committed pages in the reviewer's own worker. Network arrival
// alone does not mean the scheduler can see a change. Both observations
// use the API process clock, independent of Chromium's frame clock.
//
//   first answer visible -> release -> first applied page -> original backlog
//                                      |<--- live keyboard samples --->|
//   new grades append after that backlog and have a separate delivery check.
import assert from "node:assert/strict";

export function reconnectClock(backlog: number, now = () => performance.now()) {
  let start: number | undefined;
  let first: number | undefined;
  let drained: number | undefined;
  return {
    start() {
      start ??= now();
    },
    applied(cursor: number) {
      if (start === undefined || cursor <= 0 || drained !== undefined) return;
      const elapsed = now() - start;
      first ??= elapsed;
      if (cursor >= backlog) drained = elapsed;
    },
    result() {
      assert(first !== undefined && drained !== undefined, "Missing committed reconnect pages");
      return { first, drained };
    },
  };
}
