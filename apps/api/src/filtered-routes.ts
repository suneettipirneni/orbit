import { validFilteredDraft } from "./filtered-deck.ts";
import { oneOf, validId, safeInteger } from "./validation.ts";
import type { RouteContext, RouteResult } from "./route-context.ts";

export function routeFiltered(
  { call, batch, reads }: RouteContext,
  command: string,
  input?: Record<string, unknown>,
): RouteResult {
  if (command === "filteredOptions" && safeInteger(input?.deckId) && input.deckId >= 0)
    return call(command, { deckId: input.deckId });
  if (command === "previewFilter" && validFilteredDraft(input))
    return reads.current((path) => batch.previewFilter(path, input), {
      includeRevision: true,
    });
  if (command === "buildFilter" && validFilteredDraft(input)) return call(command, input);
  if (
    command === "manageFilter" &&
    validId(input?.deckId) &&
    oneOf(["empty", "rebuild"], input.action)
  )
    return call(command, { deckId: input.deckId, action: input.action });
}
