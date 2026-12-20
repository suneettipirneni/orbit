import type { Commands } from "@orbit/contracts";
import type { RouteContext, RouteResult } from "./route-context.ts";

export function routeHistory(
  { call }: RouteContext,
  command: string,
  input?: Record<string, unknown>,
): RouteResult {
  if (command === "timeMachine" && (input?.setId === undefined || typeof input?.setId === "string"))
    return call(command, { setId: input?.setId });
  if (command === "studySets" || command === "studyPatchPreview") return call(command, {});
  // The collection owner checks the active collection, history window and
  // pending patch against live state. Forward only these explicit operations.
  if (
    (command === "editStudySet" ||
      command === "studySetCards" ||
      command === "compareTime" ||
      command === "changeHistory" ||
      command === "clearTimeMachine") &&
    typeof input?.collectionId === "string"
  )
    return call(command, input as Commands[typeof command]["input"]);
  if (command === "decideStudyPatch" && typeof input?.token === "string")
    return call(command, input as Commands[typeof command]["input"]);
}
