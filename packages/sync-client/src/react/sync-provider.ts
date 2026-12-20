// Keep the client identity stable across renders of the same profile.
// Context distributes the client, while useSyncExternalStore distributes
// individual changes. Putting live status in context would make every
// consumer render on an idle poll, including the active review card.
//
//   open profile -> create client -> mount provider -> attach adapter
//   hide app     -> setActive(false)                  keep cache
//   unmount      -> disconnect                        keep cache
//   close owner  -> dispose                           release cache
//
// A provider may only consume an already connected client. Passing an
// adapter opts into managing that connection for this mount.

import {
  createContext,
  createElement,
  use,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { SyncClient, SyncAdapter, ProfilePause } from "../index.ts";

const Context = createContext<SyncClient | null>(null);
const PauseContext = createContext<ProfilePause | null>(null);

// The host owns the client lifetime. Effect cleanup detaches just this
// connection so Strict Mode remounts can reuse the local query cache.
export function useOrbitSync(
  client: SyncClient,
  adapter?: SyncAdapter,
  active = true,
  pause?: ProfilePause,
) {
  useEffect(() => {
    if (adapter) return pause ? pause.connect(client, adapter) : client.connect(adapter);
  }, [client, adapter, pause]);
  useEffect(() => {
    client.setActive(active);
  }, [active, client]);
}

interface SyncProviderProps {
  /** Sync client for the active profile. */
  client: SyncClient;
  /** Host integration used to connect the sync session. */
  adapter?: SyncAdapter;
  /** Whether the host is active and can run background work. */
  active?: boolean;
  /** Profile control for suspending and resuming sync. */
  pause?: ProfilePause;
  /** Content rendered inside this component. */
  children: ReactNode;
}

export function SyncProvider({ client, adapter, active, pause, children }: SyncProviderProps) {
  useOrbitSync(client, adapter, active, pause);
  // A new client means a different profile. Context alone updates the
  // data source but preserves every child's state, including unsaved
  // text, open menus and async Actions from the previous profile.
  // Change the subtree key before its first render with the new client.
  // Keep the key stable across reconnects and foreground changes so
  // those never reset a review. Both caches still belong to their hosts.
  const [profile, setProfile] = useState({ client, key: 0 });
  if (profile.client !== client) setProfile({ client, key: profile.key + 1 });
  return createElement(
    Context.Provider,
    { key: profile.key, value: client },
    createElement(PauseContext.Provider, { value: pause ?? null }, children),
  );
}

/** Observe the saved setting separately from upload progress and connection errors. */
export function useProfilePause() {
  const pause = use(PauseContext);
  if (!pause) throw Error("Pass a profile pause control to SyncProvider.");
  const state = useSyncExternalStore(pause.subscribe, pause.getSnapshot, pause.getSnapshot);
  return { state, setPaused: pause.setPaused, retry: pause.retry };
}

export function useSyncClient() {
  const client = use(Context);
  if (!client) throw Error("Mount SyncProvider for the current profile.");
  return client;
}
