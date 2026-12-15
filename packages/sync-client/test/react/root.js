// Run the public entry point through React's actual scheduler. A test
// controls the completion of each local read, so no assertion depends
// on guessing how long disk or the network will take.
import { JSDOM } from "jsdom";
import { act, createElement as h, StrictMode, Suspense } from "react";
import { createSyncClient } from "@orbit/sync-client";
import { SyncProvider } from "@orbit/sync-client/react";

export async function mount(t, Screen, props = {}) {
  const dom = new JSDOM("<main></main>");
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const { createRoot } = await import("react-dom/client");
  const node = document.querySelector("main");
  const caught = [];
  const root = createRoot(node, { onCaughtError: (error) => caught.push(error) });
  let fallbackRenders = 0;
  function Fallback() {
    fallbackRenders++;
    return "Reading";
  }
  const client = createSyncClient();
  t.after(async () => {
    await act(() => root.unmount());
    client.dispose();
    dom.window.close();
    delete globalThis.window;
    delete globalThis.document;
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });
  async function render(options) {
    await act(async () => {
      root.render(
        h(
          StrictMode,
          null,
          h(
            SyncProvider,
            { client, ...options },
            h(Suspense, { fallback: h(Fallback) }, h(Screen)),
          ),
        ),
      );
    });
  }
  await render(props);
  return { client, render, caught, fallbacks: () => fallbackRenders, text: () => node.textContent };
}
