// Attachment transfers are independent of card progress. A reviewer
// can subscribe to one rendered face while a settings screen watches
// the entire journal.
import { useState, useSyncExternalStore } from "react";
import { mediaView, type SyncState } from "../index.ts";
import { useSyncClient } from "./sync-provider.ts";
import { useSelection } from "./use-selection.ts";

export function useMediaStatus<S>(select: (status: SyncState) => S) {
  return useSelection(useSyncClient().media, select);
}

/** Refresh a rendered face only when one of its attachments is installed. */
export function useAttachmentRevision(keys: ReadonlySet<string>) {
  const { media } = useSyncClient();
  // The view remembers matching events across several batched deliveries.
  // A freshly allocated but equal set must not reset that history, including
  // in a host that ships the package without React Compiler.
  function createSubscription() {
    const files = new Set(keys);
    return { media, files, view: mediaView(media, files) };
  }
  const [subscription, replace] = useState(createSubscription);
  const { files, view } = subscription;
  if (
    subscription.media !== media ||
    files.size !== keys.size ||
    [...keys].some((key) => !files.has(key))
  )
    replace(createSubscription());
  return useSyncExternalStore(view.subscribe, view.getSnapshot, view.getSnapshot);
}
