import { useState, useSyncExternalStore } from "react";
import type { LiveQuery } from "../index.ts";
import { useLiveQuery } from "./use-live-query.ts";
import { useSyncClient } from "./sync-provider.ts";

const identity = <T>(value: T) => value;

/**
 * The client owns the first-read promise across Suspense retries. Calling
 * preload during render is safe because repeated keys share one resource.
 * A selector changes what gets rendered without starting another read.
 */
export function useSyncQuery<T>(options: LiveQuery<T>): T;
export function useSyncQuery<T, S>(options: LiveQuery<T>, select: (data: T) => S): S;
export function useSyncQuery<T, S>(options: LiveQuery<T>, select?: (data: T) => S) {
  return useLiveQuery<T, T | S>(useSyncClient().preload(options), select ?? identity);
}

const idle = () => () => {};
const empty = () => undefined;

/** Read a live view inline without suspending its parent. Passing null
 * drops the subscription and hides any previous result immediately. */
export function useQuerySnapshot<T>(options: LiveQuery<T> | null) {
  const client = useSyncClient();
  const handle = options && client.preload(options);
  const subscribe = handle?.subscribe ?? idle;
  const read = () => (handle?.hasValue ? handle.getSnapshot() : undefined);
  const data = useSyncExternalStore(subscribe, read, read);
  const error = useSyncExternalStore(
    subscribe,
    handle?.getError ?? empty,
    handle?.getError ?? empty,
  );
  return { data, error };
}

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
  // Moving to another item dismisses this item's menu. Merely hiding
  // its data would let an old open request revive it on back navigation.
  if (opened && !enabled) setOpened(undefined);
  const { data, error } = useQuerySnapshot(enabled ? options : null);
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
