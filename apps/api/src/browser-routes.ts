import {
  cardScopes,
  schedulingActions,
  validBrowserToggle,
  validSidebarSearch,
  validTagCatalogAction,
  type SavedSearch,
  type TagSelection,
} from "@orbit/contracts";
import type { RouteContext, RouteResult } from "./route-context.ts";
import { oneOf, validId, validIds } from "./validation.ts";
import { validOperationTicket } from "./operation-ticket.ts";
import { routeBrowserSearch } from "./browser-search.ts";

function validSavedSearch(value: unknown): value is SavedSearch {
  return (
    !!value &&
    typeof value === "object" &&
    "name" in value &&
    typeof value.name === "string" &&
    "query" in value &&
    typeof value.query === "string"
  );
}

function tagSelection(input?: { cardIds?: unknown; noteIds?: unknown }): TagSelection | undefined {
  if (input?.noteIds === undefined && validIds(input?.cardIds)) return { cardIds: input.cardIds };
  if (input?.cardIds === undefined && validIds(input?.noteIds)) return { noteIds: input.noteIds };
}

export function routeBrowser(
  context: RouteContext,
  command: string,
  input?: Record<string, unknown>,
): RouteResult {
  const { call, reads, batch } = context;
  if (
    command === "browserSearchHistory" &&
    typeof input?.profile === "string" &&
    (input.query === undefined || typeof input.query === "string")
  )
    return call(command, { profile: input.profile, query: input.query });
  if (
    command === "changeSavedSearch" &&
    input?.action === "save" &&
    typeof input.name === "string" &&
    typeof input.query === "string" &&
    oneOf(cardScopes, input.scope) &&
    (input.original === undefined || validSavedSearch(input.original))
  )
    return call(command, {
      action: "save",
      name: input.name,
      query: input.query,
      scope: input.scope,
      original: input.original,
    });
  if (
    command === "changeSavedSearch" &&
    input?.action === "delete" &&
    validSavedSearch(input.original)
  )
    return call(command, { action: "delete", original: input.original });
  if (command === "browserSelection") {
    const selection = tagSelection(input);
    if (selection) return reads.current((path) => batch.selection(path, selection));
    return;
  }
  if (command === "browserSidebarSearch" && validSidebarSearch(input)) return call(command, input);
  if (command === "browserSidebarCatalog" || command === "tagCatalog") return call(command, {});
  if (
    command === "changeTagCatalog" &&
    validOperationTicket(input?.ticket) &&
    validTagCatalogAction(input?.action)
  )
    return call(command, { ticket: input.ticket, action: input.action });
  if (
    (command === "undoTags" || command === "undoMoveCards") &&
    validOperationTicket(input?.ticket)
  )
    return call(command, { ticket: input.ticket });
  if (command === "changeTags" || command === "batchTagSummary" || command === "setNotesMarked") {
    const selection = tagSelection(input);
    if (!input || !selection) throw Error("Select notes or cards to edit tags.");
    if (command === "batchTagSummary") return reads.current((path) => batch.tags(path, selection));
    if (command === "setNotesMarked") {
      if (typeof input.marked !== "boolean")
        throw Error("Choose whether to mark the selected notes.");
      return call(command, { ...selection, marked: input.marked });
    } else {
      if (
        !oneOf(["add", "remove"], input.mode) ||
        typeof input.tags !== "string" ||
        !input.tags.trim()
      )
        throw Error("Choose a tag operation and enter at least one tag.");
      return call(command, { ...selection, mode: input.mode, tags: input.tags });
    }
  }
  if (command === "toggleBrowserCards") {
    if (!validBrowserToggle(input)) throw Error("Choose a current row from the selection.");
    return call(command, input);
  }
  if (
    command === "changeCards" &&
    validIds(input?.cardIds) &&
    oneOf(schedulingActions, input.action)
  )
    return call("changeCards", { cardIds: input.cardIds, action: input.action });
  if (
    command === "changeCards" &&
    validIds(input?.cardIds) &&
    input.action === "flag" &&
    typeof input.flag === "number" &&
    Number.isInteger(input.flag) &&
    input.flag >= 0 &&
    input.flag <= 7
  )
    return call("changeCards", {
      cardIds: input.cardIds,
      action: "flag",
      flag: input.flag,
    });

  if (command === "moveDestinations") return reads.current(batch.destinations);
  if (command === "moveCards" && validId(input?.deckId) && validIds(input.cardIds))
    return call(command, { deckId: input.deckId, cardIds: input.cardIds });
  return routeBrowserSearch(context, command, input);
}
