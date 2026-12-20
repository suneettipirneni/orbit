/// <reference lib="es2024.promise" />
// Keep the test's reads outside the component. Suspense is free to discard
// a first render, so a promise allocated by that render could never finish.
import { StrictMode, Suspense, useState, useTransition } from "react";
import { createRoot } from "react-dom/client";
import { createSyncClient, type LiveQuery } from "@orbit/sync-client";
import {
  SyncProvider,
  useAttachmentRevision,
  useMutation,
  useSyncQuery,
} from "@orbit/sync-client/react";

const client = createSyncClient();
const first = Promise.withResolvers<string>();
const second = Promise.withResolvers<string>();
const refresh = Promise.withResolvers<string>();
const save = Promise.withResolvers<string>();
const installed = Promise.withResolvers<void>();
const reads = [0, 0];
const pages: LiveQuery<{ name: string }>[] = [first, second].map((source, id) => ({
  key: String(id),
  dependencies: ["page-" + id],
  async load() {
    reads[id]++;
    const name = await (reads[id] === 1 ? source : refresh).promise;
    return { name };
  },
}));
client.connect({
  step: () => new Promise<never>(() => {}),
  media: {
    step: async (wait) => {
      if (wait) return new Promise<never>(() => {});
      await installed.promise;
      return { changed: true, keys: ["file"], more: false, cursor: 1, pending: 0, conflicts: 0 };
    },
  },
});

interface PageProps {
  /** Identifier for this page. */
  id: number;
}

export function Page({ id }: PageProps) {
  const title = useSyncQuery(pages[id], (row) => row.name);
  const revision = useAttachmentRevision(new Set(["file"]));
  const action = useMutation(async () => save.promise);
  return (
    <>
      <output data-file={revision}>{title}</output>
      <button onClick={() => void action.run(undefined)}>
        {action.pending ? "Saving" : "Save"}
      </button>
    </>
  );
}
export function Screen() {
  const [id, show] = useState(0);
  const [pending, start] = useTransition();
  return (
    <>
      <button onClick={() => start(() => show(1))}>{pending ? "Opening" : "Next"}</button>
      <Suspense fallback={<aside>Reading</aside>}>
        <Page id={id} />
      </Suspense>
    </>
  );
}
createRoot(document.body.appendChild(document.createElement("main"))).render(
  <StrictMode>
    <SyncProvider client={client}>
      <Screen />
    </SyncProvider>
  </StrictMode>,
);
const controls = {
  retry: (id: number) => {
    void client.retry(pages[id]);
  },
  first: () => first.resolve("First"),
  second: () => second.resolve("Second"),
  refresh: () => client.invalidate(["page-1"]),
  finish: () => refresh.resolve("Updated"),
  save: () => save.resolve("ok"),
  install: () => installed.resolve(),
  reads: () => reads,
};
declare global {
  interface Window {
    /** Browser test controls for observing sync reads. */
    asyncSync: typeof controls;
  }
}
window.asyncSync = controls;
