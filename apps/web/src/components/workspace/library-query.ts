import type { SyncClient } from "@orbit/react-hooks";
import { getLibrary } from "../../lib/api";

// Start before the workspace chunk loads. An initial error uses the existing
// Retry screen. Later failures leave the last usable library mounted.
export function preloadLibrary(client: SyncClient) {
  let opened = false;
  return client.preload({
    key: "workspace/library",
    dependencies: ["review-progress"],
    async load(signal) {
      const result = await getLibrary(signal);
      if (result.data) opened = true;
      else if (opened) throw Error(result.error);
      return result;
    },
  });
}

export type LibraryQuery = ReturnType<typeof preloadLibrary>;
