import { validSyncSettings } from "@orbit/contracts";
import { validId } from "./validation.ts";
import { validOperationTicket } from "./operation-ticket.ts";
import type { RouteContext, RouteResult } from "./route-context.ts";

export function routeSync(
  { call, desktop }: RouteContext,
  command: string,
  input?: Record<string, unknown>,
): RouteResult {
  // Desktop changes this preference via the primary window's IPC
  // bridge. Web tabs share the local collection owner's persisted flag.
  if (
    !desktop &&
    command === "orbitPause" &&
    (input?.paused === undefined || typeof input.paused === "boolean")
  )
    return call("orbitPause", { paused: input?.paused });
  if (
    command === "orbitUploadStatus" &&
    typeof input?.operationId === "string" &&
    /^[a-f0-9]{24}$/.test(input.operationId)
  )
    return call(command, { operationId: input.operationId });
  if (
    command === "orbitMediaConflictPage" &&
    (input?.name === undefined || typeof input.name === "string") &&
    (input?.before === null || validId(input?.before))
  )
    return call(command, { before: input.before, name: input.name });
  if (command === "orbitLocalStatus" || command === "orbitMediaStatus") return call(command, {});
  if (
    command === "orbitConflictPage" &&
    (input?.before === null || validId(input?.before)) &&
    (input.cardId === undefined || validId(input.cardId))
  )
    return call(command, { before: input.before, cardId: input.cardId });
  if (
    command === "orbitResolveConflict" &&
    typeof input?.id === "string" &&
    /^[a-f0-9]{24}$/.test(input.id) &&
    typeof input.version === "string" &&
    /^[a-f0-9]{64}$/.test(input.version) &&
    (input.choice === "keep" || input.choice === "restore")
  )
    return call(command, {
      id: input.id,
      version: input.version,
      choice: input.choice,
    });
  if (
    (command === "orbitSyncStep" || command === "orbitMediaStep") &&
    typeof input?.wait === "boolean"
  )
    return call(command, { wait: input.wait });
  if (!desktop) return;
  if (
    command === "checkSyncStatus" ||
    command === "syncOverview" ||
    command === "syncActivity" ||
    command === "registerAnkiWeb"
  )
    return call(command, {});
  if (
    (command === "stopMediaSync" || command === "cancelSyncSignIn") &&
    validOperationTicket(input?.ticket)
  )
    return call(command, { ticket: input.ticket });
  if (
    command === "signInToSync" &&
    validOperationTicket(input?.ticket) &&
    typeof input?.profile === "string" &&
    typeof input.version === "string" &&
    /^[a-f0-9]{64}$/.test(input.version) &&
    typeof input.username === "string" &&
    input.username.trim() &&
    typeof input.password === "string" &&
    input.password.length
  )
    return call(command, {
      ticket: input.ticket,
      profile: input.profile,
      version: input.version,
      username: input.username,
      password: input.password,
    });
  if (
    (command === "saveSyncSettings" || command === "disconnectSyncAccount") &&
    typeof input?.profile === "string" &&
    typeof input.version === "string" &&
    /^[a-f0-9]{64}$/.test(input.version)
  ) {
    const { profile, version, settings, fullSync } = input;
    if (command === "disconnectSyncAccount") return call(command, { profile, version });
    if (validSyncSettings(settings) && typeof fullSync === "boolean")
      return call(command, { profile, version, settings, fullSync });
  }
}
