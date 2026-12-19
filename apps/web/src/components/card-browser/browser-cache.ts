import { prepareFace } from "../card-preview/use-preview-face";
import { useEffect, useState } from "react";
import { readResult } from "@orbit/react-hooks";
import { request } from "../../lib/api";
import { fulfilled, preload, waitForPreload } from "../../lib/preload";
import { openingGrid } from "./grid/grid-options";
import { readSort } from "./grid/sort-preferences";
import type { BrowserResults, CardSearch } from "./use-card-search";
import { prepareInspector, loadCardInspector } from "./use-note-fields";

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
  // Scope the opening card to the same profile and revision as the page.
  // Never retain a failed or cancelled read, a live iframe, or typed input.
  let details: { id: number; card: ReturnType<typeof readDetails> } | undefined;
  function readDetails(id: number, signal: AbortSignal) {
    return prepareInspector(loadCardInspector(id, signal));
  }
  function openingCard(id: number, signal: AbortSignal) {
    if (
      details?.id === id &&
      details.card.source.status === "fulfilled" &&
      details.card.source.value.data
    )
      return details;
    details = { id, card: readDetails(id, signal) };
    return details;
  }
  function loadCatalog() {
    const controller = new AbortController();
    const read = request("browserSidebarCatalog", {}, controller.signal).catch((error) => {
      // Allow retries. An older abort may arrive after a fresh mount.
      if (catalog?.controller === controller) catalog = undefined;
      throw error;
    });
    return { controller, read, source: preload(readResult(read)) };
  }
  let catalog: ReturnType<typeof loadCatalog> | undefined;
  let pending: ReturnType<typeof start> | undefined;

  function opening(page: Page, wide: boolean, signal: AbortSignal) {
    const first = wide ? page.result.rows[0] : undefined;
    // A preview has visit-local template state. Start its two reads while
    // React builds the grid, but never put them into the revision cache.
    return {
      page,
      inspector: first && {
        ...openingCard(first.id, signal),
        preview: prepareFace(first.id, false, signal),
      },
    };
  }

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
        page = { key, result, source: fulfilled(result) };
        return opening(page, wide, controller.signal);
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
      catalog ??= loadCatalog();
      return catalog.read;
    },
    sidebarSnapshot() {
      // A resolved catalog should not mount a partial tree and then
      // rebuild it in a second commit when the same Promise settles.
      const source = catalog?.source;
      if (source?.status === "fulfilled" && source.value.data) return { source, ready: source };
    },
    // Start on navigation, before React mounts the browser or its sidebar.
    // The consuming effect takes ownership of the abort signal.
    prepare(wide: boolean): boolean {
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
      if (!key) return false;
      const cached = page?.key === key ? page : undefined;
      const controller = new AbortController();
      if (cached) {
        // Skip the transition and its optimistic second render only when
        // both the grid and any visible inspector can be read synchronously.
        const value = opening(cached, wide, controller.signal);
        const ready = fulfilled(value);
        pending = { key, controller, read: cached.source, ready, loaded: ready };
        return !value.inspector || value.inspector.card.ready.status === "fulfilled";
      }
      const { mode: _mode, ...input } = search;
      const read = request(
        "browseCardGrid",
        { ...input, includeAnswer: answer, includeRetrievability: false },
        controller.signal,
      );
      pending = start(key, read, controller, wide);
      return false;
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
      page = { key, result, source: fulfilled(result) };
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
