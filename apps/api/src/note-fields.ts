import type { FieldChange, SchemaField } from "@orbit/contracts";
function validField(v: SchemaField) {
  return (
    v &&
    (v.source === null || (Number.isSafeInteger(v.source) && v.source >= 0)) &&
    typeof v.name === "string" &&
    typeof v.font === "string" &&
    v.font.trim().length > 0 &&
    Number.isSafeInteger(v.size) &&
    v.size > 0 &&
    v.size <= 999 &&
    typeof v.description === "string" &&
    [v.rtl, v.sticky, v.plainText, v.collapsed, v.excludeFromSearch].every(
      (b) => typeof b === "boolean",
    )
  );
}
export function validFieldChange(v: FieldChange) {
  return (
    v &&
    Number.isSafeInteger(v.modelId) &&
    v.modelId > 0 &&
    typeof v.revision === "string" &&
    /^[a-f0-9]{64}$/.test(v.revision) &&
    typeof v.name === "string" &&
    Array.isArray(v.fields) &&
    v.fields.length > 0 &&
    v.fields.every(validField) &&
    Number.isSafeInteger(v.sortIndex) &&
    v.sortIndex >= 0 &&
    v.sortIndex < v.fields.length &&
    (v.confirmedRemovalCount === undefined ||
      (Number.isSafeInteger(v.confirmedRemovalCount) && v.confirmedRemovalCount >= 0))
  );
}
