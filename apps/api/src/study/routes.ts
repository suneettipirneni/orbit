import type { Call, Commands } from "@orbit/contracts";
import { validOperationTicket } from "../operation-ticket.ts";

type States = Commands["applyStudyScheduling"]["input"]["states"];

function validStates(value: unknown): value is States {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const states = value as Record<string, unknown>;
  return ["current", "again", "hard", "good", "easy"].every((key) => {
    const state = states[key];
    return !!state && typeof state === "object" && !Array.isArray(state);
  });
}

function validId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function validRating(value: unknown): value is 1 | 2 | 3 | 4 {
  return value === 1 || value === 2 || value === 3 || value === 4;
}

// Only forward renderer-facing commands. The scheduler's own turn, card ID
// and answer time stay local to the host. Unknown or invalid inputs fall
// through to the API's normal unsupported action response.
export function routeStudy(
  call: Call,
  desktop: boolean,
  command: string,
  input?: Record<string, unknown>,
) {
  if (!desktop && command === "startWebStudy" && validId(input?.deckId))
    return call(command, { deckId: input.deckId });
  if (desktop) {
    if (command === "reviewSummary") return call(command, {});
    if (
      command === "reviewCardInfo" &&
      (input?.position === "current" || input?.position === "previous")
    )
      return call(command, { position: input.position });
    if (
      command === "returnToReview" &&
      validOperationTicket(input?.sessionId) &&
      validId(input.cardId)
    )
      return call(command, { sessionId: input.sessionId, cardId: input.cardId });
  }
  if (!input || !validOperationTicket(input.id)) return;
  const { id, turn, position, action, rating } = input;
  switch (command) {
    case "studyQueue":
      return call(command, { id, resume: input.resume === true });
    case "endStudySession":
      return call(command, { id });
    case "editReviewNote":
      if (desktop) return call(command, { id });
      return;
    case "showStudyInfo":
      if (desktop && (position === "current" || position === "previous"))
        return call(command, { id, position });
      return;
    case "applyStudyScheduling":
      if (validOperationTicket(turn) && validStates(input.states))
        return call(command, { id, turn, states: input.states });
      return;
    case "buryStudyCard":
      if (validOperationTicket(turn)) return call(command, { id, turn });
      return;
    case "studyGradeResult":
      if (validOperationTicket(turn) && validRating(rating))
        return call(command, { id, turn, rating });
      return;
    case "gradeStudyCard":
      if (validOperationTicket(turn) && validRating(rating))
        return call(command, { id, turn, rating, animateRating: input.animateRating === true });
      return;
    case "reviewSummary":
      return call(command, { id });
    case "reviewSummaryAction":
      if (action === "close" || action === "undo" || action === "resume")
        return call(command, { id, action });
      if (action === "browse" && (rating === undefined || validRating(rating)))
        return call(command, { id, action, rating });
  }
}
