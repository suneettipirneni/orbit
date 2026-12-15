import { useAttachmentRevision } from "@orbit/sync-client/react";
import { mediaKeys } from "./review-media.ts";
export * from "./index.ts";
export * from "./use-conflicts.ts";
export * from "./use-review-media.ts";

export function useMediaRevision(html: string) {
  const keys = mediaKeys(html);
  return useAttachmentRevision(keys);
}
export * from "./use-attachment-history.ts";
export * from "./use-field-recovery.ts";
