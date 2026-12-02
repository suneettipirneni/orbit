export type BrowserToggle = {
  mode: "cards" | "notes";
  ids: number[];
  currentId: number;
} & ({ action: "suspend" | "bury" | "mark" } | { action: "flag"; flag: number });

export function validBrowserToggle(value: unknown): value is BrowserToggle {
  if (!value || typeof value !== "object") return false;
  const input = value as Record<string, unknown>;
  return (
    (input.mode === "cards" || input.mode === "notes") &&
    Array.isArray(input.ids) &&
    input.ids.length > 0 &&
    input.ids.every((id) => Number.isSafeInteger(id) && id > 0) &&
    input.ids.includes(input.currentId) &&
    (input.action === "mark" ||
      input.action === "suspend" ||
      input.action === "bury" ||
      (input.action === "flag" &&
        Number.isInteger(input.flag) &&
        Number(input.flag) >= 1 &&
        Number(input.flag) <= 7))
  );
}
