import type { PresetKey, PresetSettings } from "@orbit/contracts";
import { evaluateDraft, type Draft } from "./draft";

export function settingAdvice(
  field: PresetKey,
  original: PresetSettings,
  draft: Draft,
  fsrs: boolean,
) {
  const { changes, errors } = evaluateDraft(original, draft, fsrs);
  const value = { ...original, ...changes };
  const valid = (...keys: PresetKey[]) => keys.every((key) => !errors.has(key));
  if (!valid(field)) return undefined;
  if (field === "learnSteps" || field === "relearnSteps") {
    if (fsrs && (value[field].at(-1) ?? 0) >= 1440)
      return "With FSRS, keep steps shorter than one day. Longer steps can interfere with its scheduling.";
  }
  if (
    field === "graduatingIntervalGood" &&
    !fsrs &&
    valid("learnSteps") &&
    (value.learnSteps.at(-1) ?? 0) > value.graduatingIntervalGood * 1440
  )
    return "The graduating interval is shorter than the final learning step. Use at least the length of that step.";
  if (
    field === "graduatingIntervalEasy" &&
    !fsrs &&
    valid("graduatingIntervalGood") &&
    value.graduatingIntervalEasy < value.graduatingIntervalGood
  )
    return "The Easy interval is shorter than the graduating interval. Easy should schedule at least as far ahead as Good.";
  if (
    field === "minimumLapseInterval" &&
    !fsrs &&
    valid("relearnSteps") &&
    (value.relearnSteps.at(-1) ?? 0) > value.minimumLapseInterval * 1440
  )
    return "The minimum lapse interval is shorter than the final relearning step. Use at least the length of that step.";
  if (field === "maximumReviewInterval" && value.maximumReviewInterval < 180)
    return "A maximum below 180 days is not recommended. Capping long intervals can substantially increase your review workload.";
  if (field === "capAnswerTimeToSecs" && value.capAnswerTimeToSecs > 600)
    return "More than 10 minutes per answer is unusually long. Short, focused questions are easier to schedule effectively.";
  if (field === "newCardInsertOrder" && value.newCardInsertOrder === "NEW_CARD_INSERT_ORDER_RANDOM")
    return "Prefer sequential insertion and randomize Gather new cards by instead. Changing insertion order can reorder existing new cards.";
  return undefined;
}
