// A local save and a confirmed upload answer different questions.
//
//   grade() resolves     server records X      local replay records X
//           |                  |                       |
//     safe on disk       reply can get lost      whenUploaded(X) resolves
//
// The relay can record a competing grade as an alternative. Delivery
// says nothing about which grade counts, whether another device has read
// it or whether a separate attachment has finished transferring. Keep
// this optional wait outside ordinary mutations and React rendering.

import type { SyncState } from "../session/types.ts";
import type { Store } from "../store.ts";

export interface UploadReceipt {
  /** Identifies a single operation across retries. */
  operationId: string;
  /** Current state of the upload receipt. */
  state: "recorded";
  /** Position in the ordered change stream. */
  cursor: number;
}

export type UploadStatus = UploadReceipt | { operationId: string; state: "pending" | "unknown" };

/** Read one operation from local storage. Null means an unpaired profile. */
export type ReadUploadStatus = (operationId: string) => Promise<UploadStatus | null>;

// A native module may be older than its JS bundle. Validate the local
// reply before it can turn "still waiting" into a delivery guarantee.
function receiptFor(operationId: string, result: UploadStatus | null): UploadReceipt | undefined {
  if (!result) throw Error("This collection is not paired.");
  if (result.operationId !== operationId) throw Error("Mismatched sync operation ID.");
  if (result.state === "unknown") throw Error("No record of this operation in this collection.");
  if (result.state === "pending") return;
  if (result.state !== "recorded" || !Number.isSafeInteger(result.cursor) || result.cursor < 1)
    throw Error("Invalid upload receipt.");
  return { operationId, state: "recorded", cursor: result.cursor };
}

export function trackUploads(status: Store<SyncState>, read?: ReadUploadStatus) {
  const waiting = new Set<() => void>();
  let closed = false;

  async function whenUploaded(operationId: string, { signal }: { signal?: AbortSignal } = {}) {
    if (closed) throw Error("The sync client is closed.");
    if (!read) throw Error("This collection does not provide upload receipts.");
    if (typeof operationId !== "string" || !/^[a-f0-9]{24}$/.test(operationId))
      throw Error("Invalid sync operation ID.");
    if (signal?.aborted) throw signal.reason;
    const lookup = read;
    return new Promise<UploadReceipt>((resolve, reject) => {
      let done = false;
      let reading = false;
      let cursor = -1;
      function finish() {
        done = true;
        detach();
        waiting.delete(close);
        signal?.removeEventListener("abort", abort);
      }
      function close() {
        finish();
        reject(Error("The sync client is closed."));
      }
      function abort() {
        finish();
        reject(signal?.reason);
      }

      // Subscribe before the first read. If the echo commits while
      // that read is returning "pending", remember to check again.
      // Several pages may arrive during one slow bridge call. Only
      // the latest cursor matters, because receipts survive restart.
      async function check() {
        const current = status.getSnapshot().cursor;
        if (done || reading || current === cursor) return;
        reading = true;
        cursor = current;
        try {
          const receipt = receiptFor(operationId, await lookup(operationId));
          if (done) return;
          if (receipt) {
            finish();
            resolve(receipt);
          } else {
            reading = false;
            if (status.getSnapshot().cursor !== cursor) void check();
          }
        } catch (error) {
          if (done) return;
          finish();
          reject(error);
        }
      }
      const detach = status.subscribe(check);
      waiting.add(close);
      signal?.addEventListener("abort", abort, { once: true });
      void check();
    });
  }
  return {
    whenUploaded,
    dispose() {
      closed = true;
      for (const close of waiting) close();
    },
  };
}
