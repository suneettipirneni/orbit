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

  return {
    pending,
    stored,
    applied,
    get head() {
      return head;
    },
  };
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
