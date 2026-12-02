import { randomUUID } from "node:crypto";
import {
  cardScopes,
  cardSortColumns,
  noteSortColumns,
  type Call,
  type PreviewCursor,
  type PreviewSearch,
  type PreviewLocation,
} from "@orbit/contracts";

export function validPreviewSearch(search: PreviewSearch) {
  return (
    search &&
    typeof search.query === "string" &&
    (search.mode === undefined || search.mode === "cards" || search.mode === "notes") &&
    cardScopes.includes(search.scope) &&
    (search.sort === undefined ||
      (cardSortColumns.includes(search.sort?.column) &&
        (search.mode !== "notes" ||
          noteSortColumns.some((column) => column === search.sort?.column)) &&
        ["asc", "desc"].includes(search.sort?.direction))) &&
    (search.checked === undefined ||
      (Array.isArray(search.checked) &&
        search.checked.length > 0 &&
        search.checked.every((id) => Number.isSafeInteger(id) && id > 0)))
  );
}

export function previewSession(
  call: Call,
  validateCard: (id: number) => Promise<unknown>,
  open?: (id: number, cursor?: PreviewCursor, follow?: boolean) => Promise<void>,
  locate?: (location: PreviewLocation) => void,
) {
  let sequence:
    | { token: string; ids: number[]; browser: boolean; search?: PreviewSearch; current: number }
    | undefined;
  let revision = 0;
  return {
    async show(id: number, search?: PreviewSearch, follow = false) {
      if (!open || (follow && !sequence?.browser)) return;
      if (
        follow &&
        sequence?.current === id &&
        search &&
        sequence.search &&
        search.query === sequence.search.query &&
        search.scope === sequence.search.scope &&
        (search.mode ?? "cards") === (sequence.search.mode ?? "cards") &&
        search.sort?.column === sequence.search.sort?.column &&
        search.sort?.direction === sequence.search.sort?.direction
      )
        return;
      const generation = ++revision;
      const ids = search
        ? await call("previewCardIds", {
            query: search.query,
            mode: search.mode,
            scope: search.scope,
            sort: search.sort,
            checked: search.checked,
          })
        : [id];
      if (generation !== revision) return;
      const index = search?.checked ? 0 : ids.indexOf(id);
      if (index < 0 || !ids.length) throw Error("These cards are no longer in the search.");
      await validateCard(ids[index]);
      if (generation !== revision) return;
      const token = randomUUID();
      const previous = sequence;
      sequence = { token, ids, browser: !!search, search, current: ids[index] };
      try {
        await open(ids[index], { token, index, total: ids.length }, follow);
      } catch (error) {
        if (revision === generation && sequence?.token === token) sequence = previous;
        throw error;
      }
    },
    at(token: string, index: number) {
      if (
        !sequence ||
        sequence.token !== token ||
        !Number.isSafeInteger(index) ||
        index < 0 ||
        index >= sequence.ids.length
      )
        throw Error("This preview selection has ended.");
      const cardId = sequence.ids[index];
      sequence.current = cardId;
      if (sequence.search) locate?.({ cardId, search: sequence.search });
      return cardId;
    },
    clear() {
      revision++;
      sequence = undefined;
    },
  };
}
