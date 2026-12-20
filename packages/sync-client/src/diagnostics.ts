// A device has two independent kinds of unfinished work. Local edits
// wait for their own ordered echoes. The relay may also have newer
// entries this device has not applied yet. The two can overlap.
//
//   local cursor 8       remote head 11       lag 3
//                +----9----10----11
//   outbox [A, B]          ^
//                          A may already be here
//
// Adding pending and lag would count A twice. Never use the lag to
// retire an edit. A remote sample can be stale, from a different copy
// or taken before a restore. Keep a negative difference visible.
//
// This report can be shared outside the app. Only project numbers from
// the input. A real host can also hold tokens, file paths, query keys,
// card text or arbitrary server errors in the same objects.

export interface QueueSample {
  /** Number of changes waiting to sync. */
  pending: number;
  /** Unix seconds of the oldest pending save. Null if any time is unknown. */
  oldestQueuedAt: number | null;
}

export interface StreamSample extends QueueSample {
  /** Position in the ordered change stream. */
  cursor: number;
}

export interface DeviceSample {
  /** Collection associated with this operation. */
  collection: StreamSample;
  /** A device that hasn't opened its media journal has no media cursor yet. */
  media: StreamSample | null;
  /** Jobs are saved files awaiting handoff. Media pending counts sealed chunks. */
  savedFiles: QueueSample;
}

export interface RelaySample {
  /** Collection associated with this operation. */
  collection: { cursor: number };
  /** Media resources associated with the collection. */
  media: { cursor: number };
}

function count(value: number) {
  if (!Number.isSafeInteger(value) || value < 0) throw Error("Invalid sync measurement.");
  return value;
}

export function syncDiagnostics(device: DeviceSample, relay?: RelaySample, now = Date.now()) {
  const seconds = Math.floor(count(now) / 1000);
  function queue({ pending, oldestQueuedAt }: QueueSample) {
    // A backwards clock jump can make the oldest save appear to lie
    // in the future. Don't mistake it for a queue that drained instantly.
    const age = pending && oldestQueuedAt !== null ? seconds - count(oldestQueuedAt) : null;
    return { pending: count(pending), oldestAgeSeconds: age !== null && age >= 0 ? age : null };
  }
  function stream(sample: StreamSample, head?: { cursor: number }) {
    const cursor = count(sample.cursor);
    return {
      ...queue(sample),
      cursor,
      cursorLag: head === undefined ? null : count(head.cursor) - cursor,
    };
  }
  return {
    collection: stream(device.collection, relay?.collection),
    media: device.media ? stream(device.media, relay?.media) : null,
    savedFiles: queue(device.savedFiles),
  };
}
