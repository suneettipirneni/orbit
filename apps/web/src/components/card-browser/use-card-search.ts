import { useAbortRef, pendingRead, readResult, withCleanup } from "@orbit/react-hooks";
import {
  useEffect,
  useEffectEvent,
  startTransition,
  use,
  useReducer,
  useRef,
  useState,
} from "react";
import type { CardGridResults, NoteGridResults, Commands } from "@orbit/contracts";
import { openingPageKey, type BrowserCache } from "./browser-cache";
import { readSort } from "./grid/sort-preferences";
import { preload, waitForPreload } from "../../lib/preload";
import { request } from "../../lib/api";

export type BrowserMode = "cards" | "notes";
export type CardSearch = Commands["browseCards"]["input"] & { mode: BrowserMode };
export type BrowserResults = CardGridResults | NoteGridResults;
function pageRead(search: CardSearch) {
  return { search, ...pendingRead<BrowserResults>() };
}
interface GridOptions {
  /** Include the answer in card rows. */
  cardAnswer: boolean;
  /** Include recall estimates in card rows. */
  cardRetrievability: boolean;
  /** Include rendered sides in note rows. */
  noteFaces: boolean;
  /** Include recall estimates in note rows. */
  noteRetrievability: boolean;
}
function gridInput(
  search: CardSearch,
  visible: GridOptions,
): Commands["browseCardGrid"]["input"] & { includeFaces?: boolean } {
  const { mode, ...input } = search;
  return {
    ...input,
    includeRetrievability:
      mode === "cards" ? visible.cardRetrievability : visible.noteRetrievability,
    ...(mode === "cards"
      ? { includeAnswer: visible.cardAnswer }
      : { includeFaces: visible.noteFaces }),
  };
}

function startGrid(search: CardSearch, visible: GridOptions, revision: number) {
  const controller = new AbortController();
  const input = gridInput(search, visible);
  const read = preload(
    request(
      search.mode === "cards" ? "browseCardGrid" : "browseNoteGrid",
      input,
      controller.signal,
    ),
  );
  const ready = preload(
    waitForPreload(readResult(read), 32).then(() =>
      read.status === "fulfilled" ? read.value : undefined,
    ),
  );
  return { search, revision, controller, input, read, ready };
}
interface State {
  /** Current grid results and display state. */
  grid?: ReturnType<typeof startGrid>;
  /** Search expression used to narrow the results. */
  search: CardSearch;
  /** Unsaved changes being edited. */
  draft: string;
  /** Latest result for card search. */
  result?: BrowserResults;
  /** Failure to report for the current operation. */
  error?: string;
  /** Current selection in the use card search. */
  selected?: number;
  /** Boundary to focus after loading a page. */
  edge?: "first" | "last";
  /** Target to bring into view after loading. */
  locate?: { id: number; pageSize: number };
  /** File suffix identifying the selected format. */
  extension?: Promise<void>;
  /** Failure encountered while loading another page. */
  extensionError?: string;
}
type Action =
  | {
      type: "search";
      grid?: ReturnType<typeof startGrid>;
      search: CardSearch;
      selectedId?: number;
      edge?: "first" | "last";
      locate?: { id: number; pageSize: number };
    }
  | { type: "located"; search: CardSearch; page: number }
  | { type: "navigate"; page: number; edge: "first" | "last" }
  | { type: "draft"; value: string }
  | { type: "select"; id: number }
  | { type: "preview"; id: number; page: number }
  | { type: "loaded"; search: CardSearch; result: BrowserResults }
  | { type: "extending"; base: BrowserResults; source: Promise<void> }
  | { type: "extended"; base: BrowserResults; result: BrowserResults }
  | { type: "extensionFailed"; base: BrowserResults; error: string }
  | { type: "failed"; search: CardSearch; error: string };

function reduce(state: State, action: Action): State {
  switch (action.type) {
    case "extending":
      return state.result === action.base
        ? { ...state, extension: action.source, extensionError: undefined }
        : state;
    case "extensionFailed":
      return state.result === action.base
        ? { ...state, extension: undefined, extensionError: action.error }
        : state;
    case "extended": {
      if (state.result !== action.base) return state;
      const previous = action.result.page < action.base.page;
      const first = previous ? action.result : action.base;
      const second = previous ? action.base : action.result;
      return {
        ...state,
        extension: undefined,
        result: {
          ...first,
          total: action.result.total,
          rows: [...first.rows, ...second.rows],
        } as BrowserResults,
      };
    }
    case "search":
      return {
        search: action.search,
        grid: action.grid,
        draft: action.search.query,
        selected:
          action.selectedId ??
          action.locate?.id ??
          (action.search.query === state.search.query &&
          action.search.scope === state.search.scope &&
          action.search.mode === state.search.mode
            ? state.selected
            : undefined),
        locate: action.locate,
        edge: action.edge,
      };
    case "located":
      return state.search === action.search
        ? { ...state, locate: undefined, search: { ...state.search, page: action.page } }
        : state;
    case "navigate":
      return {
        ...state,
        result: undefined,
        locate: undefined,
        search: { ...state.search, page: action.page },
        edge: action.edge,
      };
    case "draft":
      return { ...state, draft: action.value };
    case "select":
      return { ...state, selected: action.id };
    case "preview":
      if (state.result?.rows.some((row) => row.id === action.id))
        return { ...state, selected: action.id, edge: undefined, locate: undefined };
      return {
        ...state,
        locate: undefined,
        selected: action.id,
        edge: undefined,
        search:
          action.page === state.search.page ? state.search : { ...state.search, page: action.page },
        result: action.page === state.search.page ? state.result : undefined,
      };
    case "loaded": {
      if (state.search !== action.search) return state;
      return {
        ...state,
        result: action.result,
        extension: undefined,
        extensionError: undefined,
        selected:
          (state.edge ? action.result.rows.at(state.edge === "first" ? 0 : -1)?.id : undefined) ??
          action.result.rows.find((row) => row.id === state.selected)?.id,
        edge: undefined,
        error: undefined,
      };
    }
    case "failed":
      return state.search === action.search
        ? { ...state, result: undefined, error: action.error }
        : state;
  }
}

export function useCardSearch(
  cache: BrowserCache,
  visitId: number | undefined,
  initialQuery: string,
  initialMode: BrowserMode | undefined,
  visible: GridOptions,
) {
  const [visit, updateVisit] = useState(() => {
    const mode = initialMode ?? "cards";
    const search: CardSearch = {
      query: initialQuery,
      scope: "all",
      page: 0,
      mode,
      sort: readSort(mode),
    };
    const key = openingPageKey(search, visible.cardAnswer, visible.cardRetrievability);
    return { visitId, search, revision: cache.revision, ...(key ? cache.get(key) : undefined) };
  });
  // A reused page still needs a fresh preview and abort controller.
  if (visitId !== undefined && visitId !== visit.visitId) {
    const key = openingPageKey(visit.search, visible.cardAnswer, visible.cardRetrievability);
    updateVisit({
      visitId,
      search: visit.search,
      revision: cache.revision,
      ...(key ? cache.get(key) : undefined),
    });
  }
  const prepared = visit.request ? use(visit.request.ready) : undefined;
  const opening = { ...visit, page: prepared?.page ?? visit.page };
  const [state, dispatch] = useReducer(reduce, {
    draft: initialQuery,
    search: opening.search,
    result: opening.page?.result,
  });
  const search = state.search;
  const [firstPage, replacePage] = useState(() => pageRead(search));
  if (firstPage.search !== search) replacePage(pageRead(search));

  const extensionRequest = useRef<AbortController | null>(null);
  const extensionDirection = useRef<"before" | "after">("after");
  const locate = state.locate;
  const {
    includeAnswer = false,
    includeFaces = false,
    includeRetrievability = false,
  } = gridInput(search, visible);
  const grid =
    state.grid?.search === search &&
    !state.grid.controller.signal.aborted &&
    state.grid.revision === cache.revision &&
    !!state.grid.input.includeAnswer === includeAnswer &&
    !!state.grid.input.includeFaces === includeFaces &&
    state.grid.input.includeRetrievability === includeRetrievability
      ? state.grid
      : undefined;
  const immediate = grid ? use(grid.ready) : undefined;
  const pendingGridRef = useAbortRef();
  function send(action: Action) {
    if (action.type !== "search" || action.locate || action.search.mode === search.mode)
      return dispatch(action);
    // Only a mode switch can retain the current grid. A submitted query
    // must replace its result set immediately so follow-up sorting, selection
    // and bulk actions cannot accidentally operate on the previous search.
    pendingGridRef.current?.abort();
    const next = startGrid(action.search, visible, cache.revision);
    pendingGridRef.current = next.controller;
    startTransition(() => dispatch({ ...action, grid: next }));
  }
  const pageKey = openingPageKey(search, includeAnswer, includeRetrievability);
  const cached =
    cache.revision === opening.revision &&
    search === opening.search &&
    pageKey === opening.page?.key
      ? opening.page
      : undefined;
  const refreshPage = useEffectEvent(() => {
    const current = state.result;
    const index = current?.rows.findIndex((row) => row.id === state.selected) ?? -1;
    return current && index >= 0
      ? current.page + Math.floor(index / current.pageSize)
      : search.page;
  });
  useEffect(() => {
    if (visitId === undefined) return;
    const openingRead = !locate && search === opening.search ? cache.take(pageKey) : undefined;
    const controller = openingRead?.controller ?? grid?.controller ?? new AbortController();
    if (pendingGridRef.current === controller) pendingGridRef.current = null;
    const { signal } = controller;
    function cancel() {
      controller.abort();
      extensionRequest.current?.abort();
    }
    if (cached) return cancel;
    if (locate) {
      request(
        "browserMatchIds",
        {
          mode: search.mode,
          query: search.query,
          scope: search.scope,
          order: { sort: search.sort },
        },
        signal,
      ).then(
        (ids) => {
          if (!signal.aborted)
            dispatch({
              type: "located",
              search,
              page: Math.floor(Math.max(0, ids.indexOf(locate.id)) / locate.pageSize),
            });
        },
        (error: Error) => {
          if (!signal.aborted) dispatch({ type: "failed", search, error: error.message });
        },
      );
      return cancel;
    }
    (
      grid?.read ??
      openingRead?.read ??
      request(
        search.mode === "cards" ? "browseCardGrid" : "browseNoteGrid",
        {
          query: search.query,
          scope: search.scope,
          page: refreshPage(),
          includeRetrievability,
          ...(search.mode === "cards" ? { includeAnswer } : { includeFaces }),
          ...(search.sort ? { sort: search.sort } : {}),
        },
        signal,
      )
    ).then(
      (result) => {
        if (!signal.aborted) {
          if (pageKey && result.page === 0) cache.save(pageKey, result);
          firstPage.resolve(result);
          startTransition(() => dispatch({ type: "loaded", search, result }));
        }
      },
      (error: Error) => {
        if (!signal.aborted) dispatch({ type: "failed", search, error: error.message });
      },
    );
    return cancel;
  }, [
    visitId,
    pendingGridRef,
    cache,
    opening.search,
    cached,
    grid,
    pageKey,
    firstPage,
    search,
    locate,
    includeAnswer,
    includeFaces,
    includeRetrievability,
  ]);
  async function extend(direction: "before" | "after", retry = false) {
    const base = state.result;
    if (!base || state.extension || extensionRequest.current || (state.extensionError && !retry))
      return;
    const page =
      direction === "before"
        ? base.page - 1
        : base.page + Math.ceil(base.rows.length / base.pageSize);
    if (page < 0 || page * base.pageSize >= base.total) return;
    const controller = new AbortController();
    extensionRequest.current = controller;

    extensionDirection.current = direction;
    const extension = pendingRead<void>();
    dispatch({ type: "extending", base, source: extension.promise });
    await withCleanup(
      async () => {
        try {
          const result = await request(
            search.mode === "cards" ? "browseCardGrid" : "browseNoteGrid",
            {
              query: search.query,
              scope: search.scope,
              page,
              includeRetrievability,
              ...(search.mode === "cards" ? { includeAnswer } : { includeFaces }),
              ...(search.sort ? { sort: search.sort } : {}),
            },
            controller.signal,
          );
          if (!controller.signal.aborted) dispatch({ type: "extended", base, result });
        } catch (error) {
          if (!controller.signal.aborted)
            dispatch({ type: "extensionFailed", base, error: (error as Error).message });
        }
      },
      () => {
        extension.resolve();
        if (extensionRequest.current === controller) {
          extensionRequest.current = null;
        }
      },
    );
  }
  const initial =
    visit.request &&
    state.result &&
    search === opening.search &&
    cache.revision === opening.revision &&
    pageKey === visit.request.key
      ? use(visit.request.loaded)
      : undefined;
  return [
    immediate && !state.result ? { ...state, result: immediate } : state,
    send,
    extend,
    () => extend(extensionDirection.current, true),
    immediate && grid
      ? grid.read
      : opening.search === search && opening.page
        ? opening.page.source
        : firstPage.promise,
    initial?.inspector,
    grid && !immediate ? JSON.stringify(search) : undefined,
  ] as const;
}
