import { useState, useSyncExternalStore } from "react";
import type { LiveQuery } from "@orbit/sync-client";
import { useLiveQuery } from "./use-live-query";
import { useSyncClient } from "./sync-provider";

/** A route can prefetch these same options before this component renders. */
export function useSyncQuery<T>(options: LiveQuery<T>) {
  return useLiveQuery(useSyncClient().preload(options));
}

const idle = () => () => {};
const empty = () => undefined;

/**
 * For a menu opened by an action, wait for local data without suspending
 * the entire screen. Only visibility lives in React. The resource handles
 * concurrent reads, late replies and updates from another device.
 *
 *   closed -> open() -> local read -> show snapshot -> live updates
 *      ^                   |                 |
 *      +------ close() ----+-----------------+
 *
 * A late reply may warm the cache but never opens a dismissed menu.
 */
export function useLazyQuery<T>(options: LiveQuery<T>) {
  const client = useSyncClient();
  const [opened, setOpened] = useState<{ client: typeof client; key: string }>();
  const enabled = opened?.client === client && opened.key === options.key;
  const handle = enabled ? client.preload(options) : undefined;
  const subscribe = handle?.subscribe ?? idle;
  const read = () => (handle?.hasValue ? handle.getSnapshot() : undefined);
  const data = useSyncExternalStore(subscribe, read, read);
  const error = useSyncExternalStore(
    subscribe,
    handle?.getError ?? empty,
    handle?.getError ?? empty,
  );
  async function open() {
    const page = client.preload(options);
    const request = { client, key: options.key };
    setOpened(request);
    // A retained view can be stale after a day boundary without any
    // database change. A cold preload and refresh join the same read.
    try {
      await page.refresh();
    } catch (cause) {
      // A failed first read must not open this menu when a later edit
      // refreshes the cache. A newer open owns its own attempt.
      setOpened((current) => (current === request ? undefined : current));
      throw cause;
    }
  }
  function close() {
    setOpened(undefined);
  }
  return { data, error, open, close };
}
