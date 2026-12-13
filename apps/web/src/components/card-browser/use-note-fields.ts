import { useAsyncRead } from "@orbit/react-hooks";

import { request } from "../../lib/api";

export const loadCardInfo = (cardId: number, signal?: AbortSignal) =>
  request("cardInfo", { cardId }, signal);
export const loadNoteDetails = (noteId: number, signal?: AbortSignal) =>
  request("noteDetails", { noteId }, signal);

export function useBrowserDetails<T, Key>(
  load: (id: Key, signal: AbortSignal) => Promise<T>,
  id: Key,
  revision: unknown,
) {
  const { data: fields, error, source } = useAsyncRead(load, id, revision);
  return { fields, error, source };
}
