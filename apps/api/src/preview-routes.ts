import { validPreviewSearch } from "./card-preview.ts";
import { safeInteger } from "./validation.ts";
import type { RouteContext, RouteResult } from "./route-context.ts";

export function routePreview(
  { call, desktop, previews, canPreview }: RouteContext,
  command: string,
  input?: Record<string, unknown>,
): RouteResult {
  if (command === "previewPreferences") return call(command, {});
  if (command === "setPreviewBackOnly" && typeof input?.enabled === "boolean")
    return call(command, { enabled: input.enabled });
  if (
    (command === "editCard" || command === "previewCard") &&
    desktop &&
    safeInteger(input?.cardId)
  ) {
    if (command === "previewCard" && canPreview) {
      if (input.search !== undefined && !validPreviewSearch(input.search))
        throw Error("Invalid preview search.");
      if (input.follow !== undefined && typeof input.follow !== "boolean")
        throw Error("Invalid preview follow option.");
      return previews.show(input.cardId, input.search, input.follow).then(() => null);
    }
    return call(command, { cardId: input.cardId });
  }
  if (command === "previewAt" && desktop && canPreview && typeof input?.token === "string")
    return Promise.resolve(previews.at(input.token, input.index));
}
