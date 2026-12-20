import { createSyncClient, type Resource, type SyncClient } from "@orbit/sync-client";
import { SyncProvider, useLiveQuery } from "@orbit/sync-client/react";
import { useLayoutEffect, Suspense, useState, useTransition } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";

type Page = { label: string; payload: Uint8Array };
const root = createRoot(document.body.appendChild(document.createElement("main")));
const pages: WeakRef<Page>[] = [];
let open: SyncClient | undefined;
let live = 0;
let finish: (() => void) | undefined;
let navigate: (handle: Resource<Page>) => void;
let back: () => void;

// Count the actual snapshots that survive a browser garbage collection.
// Holding them directly in the test would itself keep every page alive.
function read(client: SyncClient, profile: number, n: number, gate?: Promise<void>) {
  return client.preload<Page>({
    key: "page:" + n,
    dependencies: ["notes"],
    async load(signal) {
      live++;
      signal.addEventListener("abort", () => live--, { once: true });
      await gate;
      const page = { label: profile + "/" + n, payload: new Uint8Array(65536) };
      pages.push(new WeakRef(page));
      return page;
    },
  });
}

interface ResultProps {
  /** Resource handle retained by the caller. */
  handle: Resource<Page>;
}

export function Result({ handle }: ResultProps) {
  const page = useLiveQuery(handle);
  return <output>{page.label}</output>;
}

interface SearchProps {
  /** Initial page of results. */
  first: Resource<Page>;
}

function useTestNavigation(first: Resource<Page>) {
  const [current, setCurrent] = useState(first);
  const [pending, start] = useTransition();
  useLayoutEffect(() => {
    navigate = (handle) => start(() => setCurrent(handle));
    back = () => navigate(first);
  }, [first]);

  return { current, pending };
}

export function Search({ first }: SearchProps) {
  const { current, pending } = useTestNavigation(first);
  return (
    <section data-pending={pending}>
      <Suspense fallback="Loading">
        <Result handle={current} />
      </Suspense>
    </section>
  );
}

async function profile(id: number) {
  const previous = open;
  const client = createSyncClient({ capacity: 16 });
  open = client;
  const first = read(client, id, 0);
  await first.ready;
  // Keep one provider mounted. Its client identity must isolate the
  // search state even if the previous profile is still transitioning.
  flushSync(() =>
    root.render(
      <SyncProvider client={client}>
        <Search first={first} />
      </SyncProvider>,
    ),
  );
  previous?.dispose();
  // The old owner's final read resolves after replacement. Both
  // profiles use the same keys. Its value must never reach this screen.
  finish?.();
  finish = undefined;
}

async function burst(id: number) {
  const client = open!;
  const gate = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const work = [];
  for (let n = 1; n <= 128; n++) {
    const handle = read(client, id, n, n === 128 ? gate : undefined);
    navigate(handle);
    if (n !== 128) work.push(handle.ready);
  }
  await Promise.all(work);
}

const probe = {
  profile,
  burst,
  finish: () => finish?.(),
  back: () => back(),
  stats: () => ({ live, retained: pages.filter((ref) => ref.deref()).length, total: pages.length }),
  close() {
    root.unmount();
    open?.dispose();
    open = undefined;
    finish?.();
    finish = undefined;
    navigate = () => {};
    back = () => {};
  },
};
declare global {
  interface Window {
    /** Test instrumentation for observing the operation. */
    probe: typeof probe;
  }
}
window.probe = probe;
