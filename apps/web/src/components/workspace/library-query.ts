import type { SyncClient } from "@orbit/react-hooks";
import { getLibrary } from "../../lib/api";

// Start before the workspace chunk loads. An initial error uses the existing
// Retry screen. Later failures leave the last usable library mounted.
export function preloadLibrary(client: SyncClient) {
  return client.preload<Awaited<ReturnType<typeof getLibrary>> | null>({
    key: "workspace/library",
    dependencies: ["review-progress"],
    initialErrorValue: null,
    load: getLibrary,
  });
}

export type LibraryQuery = ReturnType<typeof preloadLibrary>;
