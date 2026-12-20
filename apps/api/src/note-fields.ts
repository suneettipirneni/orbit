import { isRecord, safeInteger } from "./validation.ts";
import type { FieldChange, SchemaField } from "@orbit/contracts";
function validField(v: unknown): v is SchemaField {
  return (
    isRecord(v) &&
    (v.source === null || (safeInteger(v.source) && v.source >= 0)) &&
    typeof v.name === "string" &&
    typeof v.font === "string" &&
    v.font.trim().length > 0 &&
    safeInteger(v.size) &&
    v.size > 0 &&
    v.size <= 999 &&
    typeof v.description === "string" &&
    [v.rtl, v.sticky, v.plainText, v.collapsed, v.excludeFromSearch].every(
      (b) => typeof b === "boolean",
    )
  );
}
export function validFieldChange(v: unknown): v is FieldChange {
  return (
    isRecord(v) &&
    safeInteger(v.modelId) &&
    v.modelId > 0 &&
    typeof v.revision === "string" &&
    /^[a-f0-9]{64}$/.test(v.revision) &&
    typeof v.name === "string" &&
    Array.isArray(v.fields) &&
    v.fields.length > 0 &&
    v.fields.every(validField) &&
    safeInteger(v.sortIndex) &&
    v.sortIndex >= 0 &&
    v.sortIndex < v.fields.length &&
    (v.confirmedRemovalCount === undefined ||
      (safeInteger(v.confirmedRemovalCount) && v.confirmedRemovalCount >= 0))
  );
}
