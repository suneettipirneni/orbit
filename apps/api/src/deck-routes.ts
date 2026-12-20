import type { RouteContext, RouteResult } from "./route-context.ts";
import {
  validDeckArt,
  validPresetChange,
  validPresetOptimization,
  validBatchOptimization,
  validPresetEvaluation,
  validPresetWorkload,
  validPresetSimulation,
} from "@orbit/contracts";
import { validDeckLimits } from "./deck-limits.ts";
import { validStudyChoice } from "./custom-study.ts";
import { validOperationTicket } from "./operation-ticket.ts";
import { validId, validIds, safeInteger } from "./validation.ts";

export function routeDeck(
  { call }: RouteContext,
  command: string,
  input?: Record<string, unknown>,
): RouteResult {
  if (command === "pinDeck" && safeInteger(input?.deckId) && typeof input.pinned === "boolean")
    return call("pinDeck", { deckId: input.deckId, pinned: input.pinned });
  if (command === "deckCovers") return call("deckCovers", {});
  if (
    command === "setDeckCover" &&
    validId(input?.deckId) &&
    (input.art === null || validDeckArt(input.art))
  )
    return call("setDeckCover", { deckId: input.deckId, art: input.art });
  if (command === "setSidebar" && typeof input?.collapsed === "boolean")
    return call("setSidebar", { collapsed: input.collapsed });
  if (
    (command === "organizeDeckOptions" ||
      command === "previewDeleteDeck" ||
      command === "customStudyOptions" ||
      command === "deckPresets" ||
      command === "deckLimits") &&
    validId(input?.deckId)
  )
    return call(command, { deckId: input.deckId });
  if (
    (command === "simulateDeckPreset" || command === "estimatePresetRetention") &&
    validPresetSimulation(input)
  )
    return call(command, input);
  if (command === "evaluateDeckPreset" && validPresetEvaluation(input)) return call(command, input);
  if (command === "presetRetentionWorkload" && validPresetWorkload(input))
    return call(command, input);
  if (command === "optimizeAllPresets" && validBatchOptimization(input))
    return call(command, input);
  if (command === "applyPresetBatch" && validOperationTicket(input?.ticket))
    return call(command, { ticket: input.ticket });
  if (command === "optimizeDeckPreset" && validPresetOptimization(input))
    return call(command, input);
  if (command === "cancelPresetOptimization" && validOperationTicket(input?.job))
    return call(command, { job: input.job });
  if (command === "saveDeckPreset" && validPresetChange(input)) return call(command, input);
  if (command === "saveDeckLimits" && input && validDeckLimits(input))
    return call(command, {
      ticket: input.ticket,
      overrides: input.overrides,
      ...(input.preset ? { preset: input.preset } : {}),
      ...(input.policy ? { policy: input.policy } : {}),
    });
  if (
    command === "previewMoveDeckBranches" &&
    validIds(input?.deckIds) &&
    (input.parentId === null || validId(input.parentId))
  )
    return call(command, { deckIds: input.deckIds, parentId: input.parentId });
  if (
    (command === "organizeDeck" || command === "organizeDeckResult") &&
    validOperationTicket(input?.ticket) &&
    typeof input.name === "string" &&
    typeof input.parentPath === "string" &&
    (input.parentId === null || validId(input.parentId))
  )
    return call(command, {
      ticket: input.ticket,
      name: input.name,
      parentId: input.parentId,
      parentPath: input.parentPath,
    });
  if (command === "applyCustomStudy" && input && validStudyChoice(input))
    return call(command, input);
  if (
    (command === "undoOrganizeDeck" ||
      command === "moveDeckBranches" ||
      command === "undoMoveDeckBranches" ||
      command === "undoCustomStudy" ||
      command === "deleteDeck" ||
      command === "undoDeleteDeck") &&
    validOperationTicket(input?.ticket)
  )
    return call(command, { ticket: input.ticket });
  if (command === "regularDeckNames") return call(command, {});
  if (
    command === "createDeck" &&
    typeof input?.name === "string" &&
    (input.art === undefined || validDeckArt(input.art))
  )
    return call("createDeck", { name: input.name, art: input.art });
}
