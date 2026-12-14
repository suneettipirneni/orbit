import { createContext, createElement, use, useEffect, type ReactNode } from "react";
import type { SyncClient, SyncAdapter } from "@orbit/sync-client";

const Context = createContext<SyncClient | null>(null);

// The host owns the client lifetime. Effect cleanup detaches just this
// connection so Strict Mode remounts can reuse the local query cache.
export function useOrbitSync(client: SyncClient, adapter?: SyncAdapter, active = true) {
  useEffect(() => adapter && client.connect(adapter), [client, adapter]);
  useEffect(() => {
    client.setActive(active);
  }, [active, client, adapter]);
}

export function SyncProvider({
  client,
  adapter,
  active,
  children,
}: {
  client: SyncClient;
  adapter?: SyncAdapter;
  active?: boolean;
  children: ReactNode;
}) {
  useOrbitSync(client, adapter, active);
  return createElement(Context.Provider, { value: client }, children);
}

export function useSyncClient() {
  const client = use(Context);
  if (!client) throw Error("Mount SyncProvider for the current profile.");
  return client;
}
