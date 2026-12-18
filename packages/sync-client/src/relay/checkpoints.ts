// A cursor counts saved packets. A checkpoint fingerprints their IDs in
// order. Pair them so the relay can catch a restored database that happens
// to have the same number of rows but different changes.
//
//   phone saved     next response ends       server log ends
//       40 ---------------- 56 -------------------- 90
//        |                   |                       |
//    read from 41       prefetch from 57       check a receipt here
//
// The receipt at 90 matters if the phone has already shown an image from
// that page, or has stopped resending a batch because it was stored there.
// It never lets the phone skip saving 41 through 90. Only the local
// database advances its cursor and calculates its own new fingerprint.

import { RelayPause } from "./response.ts";
import type { OutboxPage, ExchangeResult } from "./types.ts";

function isDigest(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

// The attachment store can keep the filename next to a receipt. Build
// the wire object explicitly so even extra fields from a plain JS host
// stay on the device. Reject malformed proofs before submitting edits.
export function checkpointFields(
  { cursor, checkpoint }: OutboxPage,
  receipt: OutboxPage["receipt"],
) {
  if (checkpoint !== undefined && !isDigest(checkpoint))
    throw Error("Invalid local sync checkpoint.");
  if (receipt === undefined) return { checkpoint };
  if (
    !checkpoint ||
    !Number.isSafeInteger(receipt.cursor) ||
    receipt.cursor <= cursor ||
    !isDigest(receipt.checkpoint)
  )
    throw Error("Invalid sync receipt.");
  return { checkpoint, receipt: { cursor: receipt.cursor, checkpoint: receipt.checkpoint } };
}

// A page can end before the server head. When those positions coincide,
// the two fingerprints must match. An empty response also has to return
// exactly the starting digest. A legacy store has no proof to compare.
export function readCheckpoints(
  pair: unknown,
  start: string | undefined,
  end: number,
  head: number,
  empty: boolean,
): ExchangeResult["checkpoints"] {
  if (start === undefined) return;
  if (
    !pair ||
    typeof pair !== "object" ||
    !("end" in pair) ||
    !("head" in pair) ||
    !isDigest(pair.end) ||
    !isDigest(pair.head) ||
    (end === head && pair.end !== pair.head) ||
    (empty && pair.end !== start)
  )
    throw Error("Invalid sync checkpoints.");
  return { end: pair.end, head: pair.head };
}

// Parallel responses may come from different relay instances during a
// restore. Compare only positions both responses can prove. Different
// lengths alone are normal when an upload extends the log.
//
//    pull     start 1 ---- end 3 ------ head 5
//    upload                  start 4 -- end 5 --- head 6
//                                       ^
//                   both fingerprints at 5 must agree
//
// Checking just the two heads would miss this overlap. Neither reply
// has been applied yet, so we can still pause with the queue intact.
export function checkSharedHistory(read: ExchangeResult, upload: ExchangeResult) {
  const known = new Map<number, string>();
  for (const { page, changes, head, checkpoints } of [read, upload]) {
    if (!checkpoints) continue; // Legacy stores supply no comparable proof.
    if (page.checkpoint) check(page.cursor, page.checkpoint);
    check(page.cursor + changes.length, checkpoints.end);
    check(head, checkpoints.head);
  }
  function check(cursor: number, digest: string) {
    const prior = known.get(cursor);
    if (prior !== undefined && prior !== digest)
      throw new RelayPause("Parallel sync pages disagree on history.", { historyMismatch: true });
    known.set(cursor, digest);
  }
}
