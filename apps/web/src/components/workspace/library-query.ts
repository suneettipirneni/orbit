import { reviewProgress } from "@orbit/study-sync";
import type { SyncClient } from "@orbit/sync-client";
import { getLibrary } from "../../lib/api";

// Start before the workspace chunk loads. An initial error uses the existing
// Retry screen. Later failures leave the last usable library mounted.
export function preloadLibrary(client: SyncClient) {
  return client.preload(
    reviewProgress.queryOptions<Awaited<ReturnType<typeof getLibrary>> | null>({
      key: ["workspace", "library"],
      initialErrorValue: null,
      load: getLibrary,
    }),
  );
}

export type LibraryQuery = ReturnType<typeof preloadLibrary>;
