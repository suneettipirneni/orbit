import type { FilteredDraft } from "@orbit/contracts";

const integer = (value: unknown, min: number, max = Number.MAX_SAFE_INTEGER) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object";

export function validFilteredDraft(input: unknown): input is FilteredDraft {
  return (
    record(input) &&
    integer(input.deckId, 0) &&
    typeof input.revision === "string" &&
    typeof input.name === "string" &&
    typeof input.reschedule === "boolean" &&
    typeof input.allowEmpty === "boolean" &&
    Array.isArray(input.terms) &&
    integer(input.terms.length, 1, 2) &&
    input.terms.every(
      (t) =>
        record(t) &&
        typeof t.search === "string" &&
        integer(t.limit, 1, 99999) &&
        integer(t.order, 0),
    ) &&
    [input.again, input.hard, input.good].every((v) => integer(v, 0, 99999))
  );
}
