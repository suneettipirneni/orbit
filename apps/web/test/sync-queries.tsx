/// <reference lib="es2024.promise" />
// A disposable, compiled React tree. Control the local reader separately
// from network delivery so tests can place a close or commit mid-read.
import { Suspense, useState } from "react";
import { createRoot } from "react-dom/client";
import { createSyncClient, defineQueryGroup, type SyncPage } from "@orbit/sync-client";
import { SyncProvider, useLazyQuery, useSyncQuery } from "@orbit/sync-client/react";
import { useMediaRevision, useReviewMediaAvailability } from "@orbit/study-sync/react";

const client = createSyncClient();
const group = defineQueryGroup({ topic: "items" });
let value = "first",
  reads = 0,
  checks = 0;
let gate = Promise.withResolvers<string>();
const current = group.queryOptions({ key: ["current"], load: () => value });
const menu = group.queryOptions({
  key: ["menu"],
  refreshWhenInactive: false,
  load: () => {
    reads++;
    return gate.promise;
  },
});
const files = ["cover.jpg"];
async function check() {
  checks++;
  return true;
}
export function Current() {
  const data = useSyncQuery(current);
  const revision = useMediaRevision('<img src="cover.jpg">');
  const { ready } = useReviewMediaAvailability(files, revision, check);
  return (
    <output data-ready={ready} data-revision={revision}>
      {data}
    </output>
  );
}
export function Menu() {
  const { open, close, data } = useLazyQuery(menu);
  const [failed, fail] = useState(false);
  return (
    <>
      <button
        onClick={() => {
          fail(false);
          void open().catch(() => fail(true));
        }}
      >
        Open
      </button>
      <button onClick={close}>Close</button>
      <aside>{data ?? (failed ? "failed" : "closed")}</aside>
    </>
  );
}
const root = createRoot(document.body.appendChild(document.createElement("main")));
root.render(
  <SyncProvider client={client}>
    <Suspense fallback="loading">
      <Current />
      <Menu />
    </Suspense>
  </SyncProvider>,
);

// The host normally supplies a committed page after a long poll.
// Deliver those pages by hand while exercising the real scheduler,
// cache invalidation, external store subscriptions and React rendering.
const edit = Promise.withResolvers<SyncPage>();
const attachment = Promise.withResolvers<SyncPage>();
const page = { cursor: 1, pending: 0, conflicts: 0, more: false, changed: true };
const idle = new Promise<never>(() => {});
client.connect({
  step: async (wait) => (wait ? idle : edit.promise),
  media: { step: async (wait) => (wait ? idle : attachment.promise) },
});
const control = {
  install: () => attachment.resolve({ ...page, keys: ["media:cover.jpg"] }),
  stats: () => ({ reads, checks }),
  finish: (result: string) => gate.resolve(result),
  reject: () => gate.reject(Error("unavailable")),
  retry: () => {
    gate = Promise.withResolvers<string>();
  },
  change: (label: string) => {
    value = label;
    gate = Promise.withResolvers<string>();
    client.invalidate([group.topic]);
  },
  peer: (label: string) => {
    value = label;
    gate = Promise.withResolvers<string>();
    gate.resolve(label);
    edit.resolve({ ...page, keys: [group.topic] });
  },
};
declare global {
  interface Window {
    /** Browser test controls for observing sync reads. */
    syncQueries: typeof control;
  }
}
window.syncQueries = control;
