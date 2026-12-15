import { collection } from "@orbit/study-sync";
import { useSyncClient } from "@orbit/sync-client/react";

// These screens own their button transitions and navigation. The common
// client owns invalidation and the outbox wake, even after navigation.
export function useCollectionWrite() {
  const client = useSyncClient();
  return <T>(command: () => Promise<T>) =>
    client.mutate(command, undefined, collection.mutationOptions());
}
