import { cramKinds, studyModes, type StudyChoice } from "@orbit/contracts";

export function validStudyChoice(input: Record<string, any>): input is StudyChoice {
  if (!studyModes.includes(input.mode) || !Number.isInteger(input.amount)) return false;
  const limit = input.mode === "newLimit" || input.mode === "reviewLimit";
  if (
    input.amount < (limit ? -99999 : 1) ||
    input.amount > (input.mode === "forgotten" ? 30 : 99999)
  )
    return false;
  if (input.mode !== "cram") return true;
  return (
    cramKinds.includes(input.kind) &&
    [input.include, input.exclude].every(
      (tags) =>
        Array.isArray(tags) && tags.every((tag) => typeof tag === "string" && tag.length > 0),
    )
  );
}
