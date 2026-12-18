import { useEffect, useState } from "react";
import type { Commands } from "@orbit/contracts";
import { readResult } from "@orbit/react-hooks";
import { request } from "../../lib/api";
import { preload, waitForPreload } from "../../lib/preload";
import { openingGrid } from "./grid/grid-options";
import { readSort } from "./grid/sort-preferences";
import type { BrowserResults, CardSearch } from "./use-card-search";
import { prepareInspector, loadCardInfo } from "./use-note-fields";

// The workspace stays mounted while the browser is closed. Its library
// revision changes after a local save or a peer update. Give the new
// revision its own resources before any children see the new collection.
// A late response can populate only the obsolete cache it started in.
export function useBrowserCache(revision: number) {
  const [cache, replace] = useState(() => createBrowserCache(revision));
  if (cache.revision !== revision) replace(createBrowserCache(revision));
  useEffect(() => cache.dispose, [cache]);
  return cache;
}

// Retain at most the opening page of the unfiltered card browser. A new
// collection revision gets its own cache. Never retain time-sensitive filters,
// retrievability calculations, subsequent pages or the user's selections.
function createBrowserCache(revision: number) {
  type Page = { key: string; result: BrowserResults; source: Promise<BrowserResults> };
  let page: Page | undefined;
  let catalog:
    | {
        controller: AbortController;
        read: Promise<Commands["browserSidebarCatalog"]["output"]>;
      }
    | undefined;
  let pending: ReturnType<typeof start> | undefined;

  function start(
    key: string,
    read: Promise<BrowserResults>,
    controller: AbortController,
    wide: boolean,
  ) {
    // Start details as soon as the grid yields an ID, even if a slow read
    // has already shown the skeleton. Never wait for a React commit or
    // snapshot to begin the dependent request.
    const loaded = preload(
      readResult(read).then(({ data: result }) => {
        if (controller.signal.aborted || !result) return;
        page = { key, result, source: preload(Promise.resolve(result)) };
        const first = wide ? result.rows[0] : undefined;
        const inspector = first && {
          id: first.id,
          card: prepareInspector(loadCardInfo(first.id, controller.signal)),
        };
        return { page, inspector };
      }),
    );
    const ready = preload(
      waitForPreload(loaded, 32).then(() =>
        loaded.status === "fulfilled" ? loaded.value : undefined,
      ),
    );
    return { key, controller, read, ready, loaded };
  }
  function cancel() {
    pending?.controller.abort();
    pending = undefined;
  }
  return {
    revision,
    cancel,
    dispose() {
      cancel();
      catalog?.controller.abort();
      catalog = undefined;
    },
    // A visit can end before a large library returns its tags and fields.
    // The workspace owns this read so another visit can join it immediately.
    //
    // visit A -> start -----> leave
    // visit B          -> join -----> catalog ready -> reuse until next revision
    //
    // useAsyncRead drops results for a detached view. Only replacing the
    // cache or closing the workspace should stop the shared request.
    async sidebar(visible: boolean) {
      if (!visible) return;
      if (!catalog) {
        const controller = new AbortController();
        const read = request("browserSidebarCatalog", {}, controller.signal).catch((error) => {
          // Allow retries. An older abort may arrive after a fresh mount.
          if (catalog?.controller === controller) catalog = undefined;
          throw error;
        });
        catalog = { controller, read };
      }
      return catalog.read;
    },
    // Start on navigation, before React mounts the browser or its sidebar.
    // The consuming effect takes ownership of the abort signal.
    prepare(wide: boolean) {
      cancel();
      const { answer, retrievability } = openingGrid();
      const search: CardSearch = {
        mode: "cards",
        scope: "all",
        query: "",
        page: 0,
        sort: readSort("cards"),
      };
      const key = openingPageKey(search, answer, retrievability);
      if (!key) return;
      const cached = page?.key === key ? page : undefined;
      const controller = new AbortController();
      const { mode: _mode, ...input } = search;
      const read =
        cached?.source ??
        request(
          "browseCardGrid",
          { ...input, includeAnswer: answer, includeRetrievability: false },
          controller.signal,
        );
      pending = start(key, read, controller, wide);
    },
    take(key?: string) {
      const active = pending;
      if (active && active.key === key) {
        pending = undefined;
        return active;
      }
      cancel();
    },
    get(key: string) {
      return {
        page: page?.key === key ? page : undefined,
        request: pending?.key === key ? pending : undefined,
      };
    },
    save(key: string, result: BrowserResults) {
      page = { key, result, source: preload(Promise.resolve(result)) };
    },
  };
}
export type BrowserCache = ReturnType<typeof createBrowserCache>;

export function openingPageKey(search: CardSearch, answer: boolean, retrievability: boolean) {
  if (
    search.mode !== "cards" ||
    search.scope !== "all" ||
    search.query ||
    search.page ||
    retrievability
  )
    return;
  return JSON.stringify([search.sort?.column, search.sort?.direction, answer]);
}
