import type { Commands, EditTarget } from "@orbit/contracts";
import { isRecord, strings, validId, safeInteger } from "./validation.ts";
import { validOperationTicket } from "./operation-ticket.ts";
import type { RouteContext, RouteResult } from "./route-context.ts";

function validDraft(input?: Record<string, unknown>): input is Commands["createNote"]["input"] {
  return (
    !!input &&
    (input.source === undefined ||
      (isRecord(input.source) &&
        validId(input.source.noteId) &&
        typeof input.source.revision === "string")) &&
    safeInteger(input.deckId) &&
    safeInteger(input.modelId) &&
    typeof input.guid === "string" &&
    input.guid.length > 0 &&
    input.guid.length <= 16 &&
    strings(input.names) &&
    strings(input.fields) &&
    typeof input.tags === "string"
  );
}

export function routeEditor(
  { call, reads, batch, cardFields }: RouteContext,
  command: string,
  input?: Record<string, unknown>,
): RouteResult {
  function creationOptions(target?: EditTarget) {
    return reads.current(
      (path, context) => batch.creationOptions(path, context.previousNotes, target),
      { includePreviousNotes: true, includeRevision: true },
    );
  }
  if (
    command === "editorDuplicates" &&
    validId(input?.modelId) &&
    (input.noteId === undefined || validId(input.noteId)) &&
    typeof input.firstField === "string" &&
    safeInteger(input.index) &&
    input.index >= 0
  ) {
    const { modelId, noteId, firstField, index } = input;
    return reads.current(
      (path, context) =>
        batch.editorDuplicates(path, { modelId, noteId, firstField, index }, context.missingDeck),
      { includeDeckLabel: true },
    );
  }
  if (command === "copyNoteDraft") {
    if (validId(input?.cardId) && input.noteId === undefined)
      return creationOptions({ cardId: input.cardId });
    if (validId(input?.noteId) && input.cardId === undefined)
      return creationOptions({ noteId: input.noteId });
  }
  if (command === "creationOptions") return creationOptions();
  if (
    command === "setFieldPin" &&
    validId(input?.modelId) &&
    typeof input.name === "string" &&
    input.name.length > 0 &&
    typeof input.pinned === "boolean"
  )
    return call(command, {
      modelId: input.modelId,
      name: input.name,
      pinned: input.pinned,
    });

  if ((command === "createNote" || command === "createNextNote") && validDraft(input))
    return call(command, input);
  if (command === "editableNote" && input) {
    const target = safeInteger(input.cardId)
      ? { cardId: input.cardId }
      : safeInteger(input.noteId)
        ? { noteId: input.noteId }
        : undefined;
    if (target)
      return reads.current(
        (path, context) => batch.editableNote(path, target, context.missingDeck),
        { includeDeckLabel: true },
      );
  }
  if (command === "cardFields" && safeInteger(input?.cardId)) return cardFields(input.cardId);
  if ((command === "cardInfo" || command === "cardInspector") && safeInteger(input?.cardId))
    return call(command, { cardId: input.cardId });
  if (command === "noteDetails" && safeInteger(input?.noteId)) {
    const { noteId } = input;
    return reads.current((path, context) => batch.noteDetails(path, noteId, context.missingDeck), {
      includeDeckLabel: true,
    });
  }
  if (
    (command === "saveNote" || command === "saveNoteResult") &&
    ((command === "saveNote" && input?.commandId === undefined) ||
      validOperationTicket(input?.commandId)) &&
    safeInteger(input?.noteId) &&
    typeof input.revision === "string" &&
    /^[a-f0-9]{64}$/.test(input.revision) &&
    strings(input.fields) &&
    typeof input.tags === "string"
  )
    return call(command, {
      commandId: input.commandId,
      noteId: input.noteId,
      revision: input.revision,
      fields: input.fields,
      tags: input.tags,
    });
}
