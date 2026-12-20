import { use, useEffect, useRef, useState } from "react";
import { preload, waitForPreload } from "../../lib/preload";
import type { CardSearch } from "./use-card-search";
import { readResult, useAsyncRead } from "@orbit/react-hooks";

import { request } from "../../lib/api";

export const loadCardInspector = (cardId: number, signal?: AbortSignal) =>
  request("cardInspector", { cardId }, signal);
export const loadNoteDetails = (noteId: number, signal?: AbortSignal) =>
  request("noteDetails", { noteId }, signal);

export function prepareInspector<T>(request: Promise<T>) {
  const source = preload(readResult(request));
  const ready = preload(
    waitForPreload(source, 32).then(() =>
      source.status === "fulfilled" ? source.value : undefined,
    ),
  );
  return { source, ready };
}

export type InspectorRead<T> = ReturnType<typeof prepareInspector<T>>;

// Start the read from the selection event. Waiting for the inspector to mount
// would require committing a fallback before even starting a local read.
export function useInspectorSelection(search: CardSearch, revision: number, id?: number) {
  const controller = useRef<AbortController | undefined>(undefined);
  function begin(next: number) {
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    const read =
      search.mode === "cards"
        ? { card: prepareInspector(loadCardInspector(next, request.signal)) }
        : { note: prepareInspector(loadNoteDetails(next, request.signal)) };
    return { search, revision, id: next, read };
  }
  const [selection, setSelection] = useState<ReturnType<typeof begin>>();
  useEffect(() => {
    if (selection?.search !== search || selection.revision !== revision)
      controller.current?.abort();
  }, [selection, search, revision]);
  useEffect(() => () => controller.current?.abort(), []);
  const read =
    selection &&
    selection.search === search &&
    selection.revision === revision &&
    selection.id === id
      ? selection.read
      : undefined;
  return {
    read,
    select(next: number) {
      setSelection(begin(next));
    },
  };
}

export function useBrowserDetails<T, Key>(
  load: (id: Key, signal: AbortSignal) => Promise<T>,
  id: Key,
  revision: unknown,
  prepared?: InspectorRead<T>,
) {
  // Keep the current inspector intact for a fast transition. Slow reads
  // use the same source in the inspector's keyed Suspense boundary.
  const ready = prepared ? use(prepared.ready) : undefined;
  const [initialId] = useState(id);
  const {
    data: fields,
    error,
    source,
  } = useAsyncRead(load, id, revision, { enabled: !ready, provided: prepared?.source });
  // A resolved selection doesn't need a new boundary. Keep its identity
  // stable so React doesn't snapshot a loaded-to-loaded switch.
  if (ready && prepared)
    return { ...ready, fields: ready.data, source: prepared.source, boundary: initialId };
  return { fields, error, source, boundary: prepared ? "pending-" + String(id) : id };
}
