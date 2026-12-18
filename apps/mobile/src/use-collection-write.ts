import { useSyncClient } from "@orbit/sync-client/react";

// These screens own their button transitions and navigation. The common
// client wakes the outbox. Committed database changes drive the views.
export function useCollectionWrite() {
  const client = useSyncClient();
  return <T>(command: () => Promise<T>) => client.mutate(command, undefined);
}
