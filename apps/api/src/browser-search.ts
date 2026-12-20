import { readBrowserFilterValues } from "@orbit/collection/browser-filter-values";
import { readBrowserCards, readCardGridPage } from "@orbit/collection/card-grid-page";
import { readNoteGridPage } from "@orbit/collection/note-grid-page";
import { cardScopes } from "@orbit/contracts";
import { browserRowRange, validBrowserSort } from "./browser-row-range.ts";
import type { RouteContext, RouteResult } from "./route-context.ts";
import { isRecord, oneOf, safeInteger, validId } from "./validation.ts";

export function routeBrowserSearch(
  { call, reads }: RouteContext,
  command: string,
  input?: Record<string, unknown>,
): RouteResult {
  if (!input) return;
  const { field, query, scope, mode, sort } = input;
  if (command === "browserFilterValues" && oneOf(["deck", "tag", "note", "card"], field))
    return reads.current((path) => readBrowserFilterValues(path, field));
  if (typeof query !== "string" || !oneOf(cardScopes, scope)) return;

  // Range selection must use the same ordering as the full match list, even
  // when the endpoints are on different pages.
  if (command === "browserRowRange" || command === "browserMatchIds") {
    if (!oneOf(["cards", "notes"], mode)) return;
    if (command === "browserRowRange") {
      const { anchorId, targetId } = input;
      if (!validId(anchorId) || !validId(targetId) || !validBrowserSort(sort, mode === "notes"))
        return;
      return reads.current(() =>
        browserRowRange(call, { mode, query, scope, sort, anchorId, targetId }),
      );
    }
    const { order } = input;
    if (order === undefined) return call(command, { mode, query, scope });
    if (!isRecord(order)) return;
    const orderSort = order.sort;
    if (!validBrowserSort(orderSort, mode === "notes")) return;
    return call(command, { mode, query, scope, order: { sort: orderSort } });
  }

  const cards = command === "browseCards" || command === "browseCardGrid";
  if (!cards && command !== "browseNotes" && command !== "browseNoteGrid") return;
  const { page, pageSize, includeAnswer, includeFaces, includeRetrievability, dueOrder } = input;
  if (!safeInteger(page) || page < 0 || !validBrowserSort(sort, !cards)) return;
  // Reject options belonging to another view. Grid page sizes are fixed by
  // the collection, while the compact card browser can request a smaller page.
  if (
    pageSize !== undefined &&
    (command !== "browseCards" || !safeInteger(pageSize) || pageSize < 1 || pageSize > 50)
  )
    return;
  if (
    includeFaces !== undefined &&
    (command !== "browseNoteGrid" || typeof includeFaces !== "boolean")
  )
    return;
  if (
    includeRetrievability !== undefined &&
    (command === "browseNotes" || typeof includeRetrievability !== "boolean")
  )
    return;
  if (includeAnswer !== undefined && (!cards || typeof includeAnswer !== "boolean")) return;
  if (dueOrder !== undefined && (!cards || !oneOf(["asc", "desc"], dueOrder))) return;

  const search = { query, scope, page, ...(sort && { sort }) };
  if (cards) {
    const readPage = command === "browseCards" ? readBrowserCards : readCardGridPage;
    return reads.current((path) =>
      readPage(path, () =>
        call("cardGridSource", {
          ...search,
          ...(pageSize !== undefined && { pageSize }),
          ...(dueOrder && { dueOrder }),
          includeAnswer: includeAnswer ?? command === "browseCardGrid",
          includeRetrievability: includeRetrievability ?? true,
        }),
      ),
    );
  }
  if (command === "browseNoteGrid")
    return reads.current((path) =>
      readNoteGridPage(path, () =>
        call("noteGridSource", {
          ...search,
          includeFaces: includeFaces ?? true,
          includeRetrievability: includeRetrievability ?? true,
        }),
      ),
    );
  return call("browseNotes", search);
}
