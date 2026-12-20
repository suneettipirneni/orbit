// Imagine a phone with five saved edits (A through E) reconnecting after
// a week offline. The Mac also made changes during that week. The relay
// can store A through C before the phone finishes reading the Mac's work.
//
// When a device comes back online it can have a long queue in both
// directions. Sending the oldest batch on every pull wastes bandwidth.
// Removing it on HTTP success loses the information needed for replay.
//
//   durable queue     [A B C] [D E]       stays intact until local apply
//   upload receipt         ^ lastID=C     skip through C for the next POST
//   log          ... peer edits ... A B C ...    head at receipt time
//
// The anchor is a transport optimization. A server verdict can still be
// a conflict. The next launch can resend identical bytes because the
// relay recognizes a retry by ID and checks that its bytes match.

import { checkSharedHistory } from "./checkpoints.ts";
import { RelayPause } from "./response.ts";
import { deltaWindow, standardWindow } from "./delta.ts";

import type { ReadAhead, Transfer } from "./read-ahead.ts";
import type { LogEntry, OutboxPage, Packet, RelayStore } from "./types.ts";

export function createUploadWindow(store: RelayStore) {
  // Legacy relays omit the checkpoint, but a head is only useful with
  // the exact packet that ends the acknowledged prefix.
  let anchor: { head: number; lastID: string; checkpoint?: string } | undefined;

  function reset() {
    anchor = undefined;
  }

  function applied(cursor: number) {
    if (anchor && cursor >= anchor.head) reset();
  }

  async function pending(limit: number): Promise<OutboxPage> {
    if (anchor) {
      const { cursor } = await store.status();
      applied(cursor);
      if (anchor) {
        if (store.pendingAfter) return store.pendingAfter(anchor.lastID, limit);
        // Stores that cannot seek in the outbox must wait for the echo.
        const position = await store.pending(1);
        return { cursor: position.cursor, checkpoint: position.checkpoint, packets: [] };
      }
    }
    return store.pending(limit);
  }

  function stored(packets: Packet[], through: number, digest?: string) {
    if (!packets.length) return;
    anchor = { head: through, lastID: packets[packets.length - 1].id, checkpoint: digest };
  }

  // Only pipeline a contiguous page of our own decisions. The server has
  // ordered this batch, so the next durable batch may now be submitted.
  // Replaying the current page remains the only way to retire these rows.
  async function pipeline(
    page: OutboxPage,
    changes: LogEntry[],
    ahead: ReadAhead,
    signal: AbortSignal,
    encoded: boolean,
  ) {
    const { packets, cursor } = page;
    if (
      !store.pendingAfter ||
      !anchor ||
      packets.length < standardWindow ||
      packets.length !== changes.length ||
      !packets.every(({ id, body }, i) => id === changes[i].id && body === changes[i].body)
    )
      return;
    // A reset or newer receipt while the owner yields invalidates this
    // speculative upload, even when the replacement has the same cursor.
    const submitted = anchor;
    try {
      // Decoding, staging the next upload and applying SQLite changes
      // can each fit in a frame but exceed it together. Give queued
      // grades a turn on both sides of staging a full batch.
      await yieldToOwner();
      if (signal.aborted || submitted !== anchor) return;
      const next = await store.pendingAfter(submitted.lastID, deltaWindow);
      if (
        next.cursor === cursor &&
        next.packets.length > 1 &&
        !signal.aborted &&
        anchor === submitted
      ) {
        ahead.start(
          { cursor: submitted.head, checkpoint: submitted.checkpoint, packets: next.packets },
          signal,
          encoded,
        );
        await yieldToOwner();
      }
    } catch {
      // An optional local seek must never prevent replay. Retry from the
      // durable queue on the next step, including single-packet fragments.
    }
  }

  return {
    pipeline,
    reset,
    // A receipt is a promise that the relay already stored a batch.
    // Only trust it to skip those queued edits while the same history
    // still exists. The next request asks the relay to check that too.
    get receipt() {
      return anchor?.checkpoint
        ? { cursor: anchor.head, checkpoint: anchor.checkpoint }
        : undefined;
    },
    pending,
    stored,
    applied,
    get head() {
      return anchor?.head ?? 0;
    },
  };
}

function yieldToOwner() {
  const host = globalThis as { setImmediate?: (fn: () => void) => unknown };
  return new Promise<void>((resolve) => (host.setImmediate ?? setTimeout)(resolve));
}

// The active read already covers the next local prefix. Submit newer
// packets from the server's last known head to avoid downloading that
// prefix twice. Only the read may supply changes or advance local state.
export async function combineUpload(
  read: Promise<Transfer>,
  upload: Promise<Transfer>,
  page: OutboxPage,
): Promise<Transfer> {
  const [prefix, receipt] = await Promise.allSettled([read, upload]);
  // A transport failure on one request cannot cancel an explicit
  // refusal on the other. In particular, a temporary upload outage
  // must never turn a history mismatch into an automatic retry.
  // Prefer a refusal that needs intervention over a server upgrade
  // notice, since the latter automatically retries once a minute.
  if (
    receipt.status === "rejected" &&
    receipt.reason instanceof RelayPause &&
    receipt.reason.reason.updateRequired !== "server"
  )
    throw receipt.reason;
  if (prefix.status === "rejected" && prefix.reason instanceof RelayPause) throw prefix.reason;
  if (receipt.status === "rejected") throw receipt.reason;
  if (prefix.status === "rejected") throw prefix.reason;
  checkSharedHistory(prefix.value, receipt.value);
  // The read supplies the end of the next replayable page. Whichever
  // response saw the longer log supplies the starting point for uploads.
  const tip = receipt.value.head >= prefix.value.head ? receipt.value : prefix.value;
  const checkpoints = prefix.value.checkpoints &&
    tip.checkpoints && {
      end: prefix.value.checkpoints.end,
      head: tip.checkpoints.head,
    };
  return {
    page,
    checkpoints,
    changes: prefix.value.changes,
    head: Math.max(prefix.value.head, receipt.value.head),
    compact: prefix.value.compact && receipt.value.compact,
    encoded: prefix.value.encoded && receipt.value.encoded,
  };
}
