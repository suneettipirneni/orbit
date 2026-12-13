import { pendingRead } from "@orbit/react-hooks";
import { startTransition, useMemo, useEffect, useEffectEvent, useReducer, useRef } from "react";
import type { CardGridResults, NoteGridResults, Commands } from "@orbit/contracts";
import { readSort } from "./grid/sort-preferences";
import { request } from "../../lib/api";

export type BrowserMode = "cards" | "notes";
export type CardSearch = Commands["browseCards"]["input"] & { mode: BrowserMode };
export type BrowserResults = CardGridResults | NoteGridResults;
function pageRead(search: CardSearch) {
  return { search, ...pendingRead<BrowserResults>() };
}
interface State {
  search: CardSearch;
  draft: string;
  result?: BrowserResults;
  error?: string;
  selected?: number;
  edge?: "first" | "last";
  locate?: { id: number; pageSize: number };
  extension?: Promise<void>;
  extensionError?: string;
}
type Action =
  | {
      type: "search";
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
  revision: number,
  initialQuery: string,
  initialMode: BrowserMode | undefined,
  visible: {
    cardAnswer: boolean;
    cardRetrievability: boolean;
    noteFaces: boolean;
    noteRetrievability: boolean;
  },
) {
  const [state, dispatch] = useReducer(reduce, initialMode ?? "cards", (mode): State => ({
    draft: initialQuery,
    search: { query: initialQuery, scope: "all", page: 0, mode, sort: readSort(mode) },
  }));
  const search = state.search;
  const firstPage = useMemo(() => pageRead(search), [search]);
  const refreshPage = useEffectEvent(() => {
    const current = state.result;
    const index = current?.rows.findIndex((row) => row.id === state.selected) ?? -1;
    return current && index >= 0
      ? current.page + Math.floor(index / current.pageSize)
      : search.page;
  });

  const extensionRequest = useRef<AbortController | null>(null);
  const extensionDirection = useRef<"before" | "after">("after");
  const locate = state.locate;
  const includeAnswer = search.mode === "cards" && visible.cardAnswer;
  const includeFaces = search.mode === "notes" && visible.noteFaces;
  const includeRetrievability =
    search.mode === "cards" ? visible.cardRetrievability : visible.noteRetrievability;
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    function cancel() {
      controller.abort();
      extensionRequest.current?.abort();
    }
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
    ).then(
      (result) => {
        if (!signal.aborted) {
          firstPage.resolve(result);
          startTransition(() => dispatch({ type: "loaded", search, result }));
        }
      },
      (error: Error) => {
        if (!signal.aborted) dispatch({ type: "failed", search, error: error.message });
      },
    );
    return cancel;
  }, [firstPage, search, locate, revision, includeAnswer, includeFaces, includeRetrievability]);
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
    } finally {
      extension.resolve();
      if (extensionRequest.current === controller) {
        extensionRequest.current = null;
      }
    }
  }
  return [
    state,
    dispatch,
    extend,
    () => extend(extensionDirection.current, true),
    firstPage.promise,
  ] as const;
}
