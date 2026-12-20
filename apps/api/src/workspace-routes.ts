import {
  type Commands,
  validStudyPreferences,
  validDeckPackageOptions,
  nativeActions,
} from "@orbit/contracts";
import { oneOf, safeInteger, strings } from "./validation.ts";
import { validOperationTicket } from "./operation-ticket.ts";
import type { RouteContext, RouteResult } from "./route-context.ts";

export function routeWorkspace(
  { call, desktop, reads }: RouteContext,
  command: string,
  input?: Record<string, unknown>,
): RouteResult {
  if (command === "library")
    return call("library", {}).then((library) => ({ ...library, desktop }));
  if (!desktop) return;
  if (
    command === "saveStudyPreferences" &&
    typeof input?.profile === "string" &&
    validStudyPreferences(input.previous) &&
    validStudyPreferences(input.settings)
  )
    return call(command, {
      profile: input.profile,
      previous: input.previous,
      settings: input.settings,
    });
  if (command === "cardNetworkSettings") return call(command, {});
  if (
    command === "saveCardNetworkSettings" &&
    typeof input?.profile === "string" &&
    strings(input.previous) &&
    strings(input.domains)
  )
    return call(command, {
      profile: input.profile,
      previous: input.previous,
      domains: input.domains,
    });
  if (command === "customScheduling") return call(command, {});
  if (
    command === "saveCustomScheduling" &&
    typeof input?.profile === "string" &&
    typeof input.previous === "string" &&
    typeof input.source === "string" &&
    input.source.length <= 200000
  )
    return call(command, {
      profile: input.profile,
      previous: input.previous,
      source: input.source,
    });
  if (command === "studyPreferences") return call(command, {});
  if (command === "workspacePrompt") return call(command, {});
  if (
    command === "answerWorkspacePrompt" &&
    validOperationTicket(input?.ticket) &&
    typeof input.accepted === "boolean" &&
    (input.options === undefined || validDeckPackageOptions(input.options)) &&
    (input.direction === undefined ||
      (input.accepted &&
        input.options === undefined &&
        (input.direction === "upload" || input.direction === "download")))
  ) {
    // A full sync can replace the database while a snapshot reader has the old WAL open.
    const answer: Commands["answerWorkspacePrompt"]["input"] = {
      ticket: input.ticket,
      accepted: input.accepted,
      options: input.options,
      direction: input.direction,
    };
    if (!input.direction) return call(command, answer);
    return reads
      .whileSuspended(async () => {
        await call(command, answer);
      })
      .then(() => null);
  }
  if (
    command === "native" &&
    oneOf(nativeActions, input?.action) &&
    (input.deckId === undefined || safeInteger(input.deckId)) &&
    (input.modelId === undefined || safeInteger(input.modelId))
  )
    return call(command, { action: input.action, deckId: input.deckId, modelId: input.modelId });
}
