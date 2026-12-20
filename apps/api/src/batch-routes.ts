import { isStockNoteType } from "@orbit/contracts";
import { validSchedule } from "./card-schedule.ts";
import { oneOf, validId, validIds } from "./validation.ts";
import { validOperationTicket } from "./operation-ticket.ts";
import type { RouteContext, RouteResult } from "./route-context.ts";
// -1 means that a field or card template has no destination in the new type.
function validMapping(value: unknown): value is number[] {
  return Array.isArray(value) && value.every((v) => Number.isSafeInteger(v) && v >= -1);
}

export function routeBatch(
  { call }: RouteContext,
  command: string,
  input?: Record<string, unknown>,
): RouteResult {
  if (
    command === "replaceScope" &&
    ((input?.mode === "collection" && Array.isArray(input.ids) && input.ids.length === 0) ||
      (oneOf(["cards", "notes"], input?.mode) && validIds(input.ids)))
  )
    return call(command, { mode: input.mode, ids: input.ids });
  if (
    command === "replaceNotes" &&
    validOperationTicket(input?.ticket) &&
    oneOf(["allFields", "field", "tags"], input.target) &&
    typeof input.field === "string" &&
    typeof input.search === "string" &&
    input.search.length > 0 &&
    typeof input.replacement === "string" &&
    typeof input.regex === "boolean" &&
    typeof input.matchCase === "boolean"
  )
    return call(command, {
      ticket: input.ticket,
      target: input.target,
      field: input.field,
      search: input.search,
      replacement: input.replacement,
      regex: input.regex,
      matchCase: input.matchCase,
    });
  if (command === "undoReplaceNotes" && validOperationTicket(input?.ticket))
    return call(command, { ticket: input.ticket });
  if (
    (command === "previewDeleteNotes" || command === "noteTypeChangeScope") &&
    oneOf(["notes", "cards"], input?.mode) &&
    validIds(input.ids)
  )
    return call(command, { mode: input.mode, ids: input.ids });
  if (
    command === "noteTypeMapping" &&
    validOperationTicket(input?.ticket) &&
    validId(input.targetId)
  )
    return call(command, { ticket: input.ticket, targetId: input.targetId });
  if (
    command === "convertNoteType" &&
    validOperationTicket(input?.ticket) &&
    validMapping(input.fields) &&
    validMapping(input.cards)
  )
    return call(command, {
      ticket: input.ticket,
      fields: input.fields,
      cards: input.cards,
    });
  if (
    command === "restoreType" &&
    validOperationTicket(input?.ticket) &&
    isStockNoteType(input.kind)
  )
    return call(command, { ticket: input.ticket, kind: input.kind });
  if (
    (command === "undoTypeConversion" ||
      command === "deleteType" ||
      command === "undoDeleteType" ||
      command === "undoRestoreType" ||
      command === "deleteNotes" ||
      command === "undoDeleteNotes") &&
    validOperationTicket(input?.ticket)
  )
    return call(command, { ticket: input.ticket });
  if (command === "scheduleScope" && validIds(input?.cardIds))
    return call(command, { cardIds: input.cardIds });
  if (
    command === "scheduleCards" &&
    validOperationTicket(input?.ticket) &&
    validSchedule(input.change)
  )
    return call(command, { ticket: input.ticket, change: input.change });
  if (command === "undoSchedule" && validOperationTicket(input?.ticket))
    return call(command, { ticket: input.ticket });
}
