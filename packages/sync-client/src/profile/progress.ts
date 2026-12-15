// A native module can outlive an update to the JavaScript bundle.
// TypeScript cannot check its reply at runtime. Treat a broken bridge
// like a failed read, keeping the last good snapshot and retrying.
// Never turn missing data into permission to upload, a zero outbox,
// or proof that the device has intentionally opted out of sync.

import type { SyncCounts, SyncPage } from "../session/types.ts";

function decode(input: unknown): unknown {
  if (typeof input !== "string") return input;
  try {
    return JSON.parse(input);
  } catch {
    // Parser errors may quote the input. Host responses are private.
    throw Error("Unreadable sync progress from the local owner.");
  }
}

function count(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function validCounts(status: SyncCounts) {
  return (
    count(status.cursor) &&
    count(status.pending) &&
    count(status.conflicts) &&
    (status.receiving === undefined || count(status.receiving)) &&
    (status.seedRemaining === undefined || count(status.seedRemaining))
  );
}

export function readCounts(input: unknown): SyncCounts | null {
  const value = decode(input);
  if (value === null) return null;
  if (typeof value === "object" && !Array.isArray(value)) {
    const status = value as SyncCounts;
    if (validCounts(status)) return status;
  }
  throw Error("Invalid sync counters from the local owner.");
}

// Only a completed step can claim that rows changed. A local status
// result with the same cursor is insufficient. For example, a missing
// changed flag would silently skip refreshing the deck list on a rename.
export function readPage(input: unknown, activeChangeKey = "activeChanged"): SyncPage | null {
  const decoded = readCounts(input) as SyncPage | null;
  if (decoded === null) return null;
  const page =
    activeChangeKey === "activeChanged"
      ? decoded
      : { ...decoded, activeChanged: Reflect.get(decoded, activeChangeKey) };
  if (
    typeof page.changed !== "boolean" ||
    typeof page.more !== "boolean" ||
    [
      page.activeChanged,
      page.interrupted,
      page.accessDenied,
      page.historyMismatch,
      page.serverStorageFull,
    ].some((flag) => flag !== undefined && typeof flag !== "boolean") ||
    (page.updateRequired !== undefined &&
      page.updateRequired !== "app" &&
      page.updateRequired !== "server") ||
    (page.invalidPacket !== undefined && !count(page.invalidPacket)) ||
    (page.keys !== undefined &&
      !(Array.isArray(page.keys) && page.keys.every((key) => typeof key === "string")))
  )
    throw Error("Invalid sync page from the local owner.");
  return page;
}
