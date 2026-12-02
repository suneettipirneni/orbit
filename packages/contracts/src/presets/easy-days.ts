export const easyDayNames = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;
export function validEasyDays(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length === 7 &&
    value.every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1)
  );
}
export function easyDaysOrDefault(value: unknown): number[] {
  return validEasyDays(value) ? value : Array<number>(7).fill(1);
}
