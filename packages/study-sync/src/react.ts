import { reviewHandoff } from "./review-handoff.ts";
import { useAttachmentRevision, useSyncPaused, useSyncStatus } from "@orbit/sync-client/react";
import { mediaKeys } from "./review-media.ts";
export * from "./index.ts";
export * from "./use-conflicts.ts";
export * from "./use-review-media.ts";

export function useMediaRevision(input: string | ReadonlySet<string>) {
  const keys = typeof input === "string" ? mediaKeys(input) : input;
  return useAttachmentRevision(keys);
}
export * from "./use-attachment-history.ts";
export * from "./use-field-recovery.ts";

// Subscribe to a small, synchronous projection. Receiving the next page
// should neither suspend a completed session nor reread its grade history.
export function useReviewHandoff() {
  const paused = useSyncPaused();
  return useSyncStatus((state) => reviewHandoff(state, paused));
}
export * from "./use-filter-values.ts";
