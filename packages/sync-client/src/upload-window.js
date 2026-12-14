import { deltaWindow, standardWindow } from "./delta.js";

// The server can store a batch long before its decisions reach the local
// cursor. Keep one in-memory anchor. Losing it only causes a safe retry.
export function createUploadWindow(store) {
  let head = 0;
  let lastID;

  function applied(cursor) {
    if (cursor >= head) {
      head = 0;
      lastID = undefined;
    }
  }

  async function pending(limit) {
    if (head) {
      const { cursor } = await store.status();
      applied(cursor);
      if (head) {
        if (store.pendingAfter) return store.pendingAfter(lastID, limit);
        // Stores that cannot seek in the outbox must wait for the echo.
        return { cursor, packets: [] };
      }
    }
    return store.pending(limit);
  }

  function stored(packets, through) {
    if (!packets.length) return;
    lastID = packets.at(-1).id;
    head = through;
  }

  // Only pipeline a contiguous page of our own decisions. The server has
  // ordered this batch, so the next durable batch may now be submitted.
  // Replaying the current page remains the only way to retire these rows.
  async function pipeline(page, changes, ahead, signal, encoded) {
    const { packets, cursor } = page;
    if (
      !store.pendingAfter ||
      packets.length < standardWindow ||
      packets.length !== changes.length ||
      !packets.every(({ id, body }, i) => id === changes[i].id && body === changes[i].body)
    )
      return;
    try {
      // Decoding, staging the next upload and applying SQLite changes
      // can each fit in a frame but exceed it together. Give queued
      // grades a turn on both sides of staging a full batch.
      await yieldToOwner();
      if (signal.aborted) return;
      const next = await store.pendingAfter(lastID, deltaWindow);
      if (next.cursor === cursor && next.packets.length > 1 && !signal.aborted) {
        ahead.start(head, signal, next.packets, encoded);
        await yieldToOwner();
      }
    } catch {
      // An optional local seek must never prevent replay. Retry from the
      // durable queue on the next step, including single-packet fragments.
    }
  }

  return {
    pipeline,
    pending,
    stored,
    applied,
    get head() {
      return head;
    },
  };
}

function yieldToOwner() {
  return new Promise((resolve) => (globalThis.setImmediate ?? setTimeout)(resolve, 0));
}

// The active read already covers the next local prefix. Submit newer
// packets from the server's last known head to avoid downloading that
// prefix twice. Only the read may supply changes or advance local state.
export async function combineUpload(read, upload, page) {
  const [prefix, receipt] = await Promise.allSettled([read, upload]);
  if (receipt.status === "rejected") throw receipt.reason;
  if (prefix.status === "rejected") throw prefix.reason;
  return {
    page,
    changes: prefix.value.changes,
    head: Math.max(prefix.value.head, receipt.value.head),
    compact: prefix.value.compact && receipt.value.compact,
    encoded: prefix.value.encoded && receipt.value.encoded,
  };
}
