import {
  numericRanges,
  durationRanges,
  easyDaysOrDefault,
  multiplierRanges,
  isMultiplier,
  stepKeys,
  trainingKeys,
  validPresetValue,
  type PresetKey,
  type PresetSettings,
} from "@orbit/contracts";

export type Draft = Partial<Record<PresetKey, string | boolean>>;
const minutes = { s: 1 / 60, m: 1, h: 60, d: 1440 };
function parseSteps(text: string) {
  if (!text.trim()) return [];
  return text
    .trim()
    .split(/\s+/)
    .map((step) => {
      const match = /^(\d+(?:\.\d+)?|\.\d+)([smhd]?)$/i.exec(step);
      if (!match) return NaN;
      const unit = (match[2].toLowerCase() || "m") as keyof typeof minutes;
      return Number(match[1]) * minutes[unit];
    });
}
export function displayValue(key: PresetKey, value: PresetSettings[PresetKey]) {
  if (key === "fsrsParams6" && Array.isArray(value)) return value.join(", ");
  if (key === "historicalRetention" && typeof value === "number")
    return String(Number((value * 100).toFixed(2)));
  if (key === "easyDaysPercentages") return JSON.stringify(easyDaysOrDefault(value));
  if (isMultiplier(key) && typeof value === "number") return value.toFixed(2);
  if (!Array.isArray(value)) return typeof value === "number" ? String(value) : value;
  return value
    .map((n) =>
      n % 1440 === 0
        ? n / 1440 + "d"
        : n % 60 === 0
          ? n / 60 + "h"
          : n < 1
            ? Number((n * 60).toPrecision(6)) + "s"
            : Number(n.toPrecision(7)) + "m",
    )
    .join(" ");
}
export function visibleSetting(key: PresetKey, fsrs: boolean) {
  return (
    (fsrs || !["historicalRetention", "fsrsParams6"].includes(key)) &&
    (fsrs || !trainingKeys.some((k) => k === key)) &&
    (!fsrs ||
      (!isMultiplier(key) &&
        !["graduatingIntervalGood", "graduatingIntervalEasy", "minimumLapseInterval"].includes(
          key,
        )))
  );
}
export function evaluateDraft(original: PresetSettings, draft: Draft, fsrs: boolean) {
  const changed: [string, unknown][] = [];
  const errors = new Map<PresetKey, string>();
  for (const [field, value] of Object.entries(draft)) {
    const key = field as PresetKey;
    if (!visibleSetting(key, fsrs) || value === displayValue(key, original[key])) continue;
    let parsed: unknown = key === "paramSearch" ? String(value).trim() : value;
    if (key === "fsrsParams6") {
      const text = String(value).trim();
      parsed = text ? text.split(",").map((part) => (part.trim() ? Number(part.trim()) : NaN)) : [];
    }
    if (key === "historicalRetention") {
      const text = String(value).trim();
      parsed = /^(?:\d+\.?\d*|\.\d+)$/.test(text) ? Number(text) / 100 : NaN;
    }
    if (key === "easyDaysPercentages") {
      try {
        parsed = JSON.parse(String(value));
      } catch {
        parsed = null;
      }
    }
    if (key in numericRanges) parsed = /^\d+$/.test(String(value)) ? Number(value) : NaN;
    if (key in durationRanges) {
      const text = String(value).trim();
      parsed = /^(?:\d+\.?\d*|\.\d+)$/.test(text) ? Number(text) : NaN;
    }
    if (isMultiplier(key)) {
      const text = String(value).trim();
      parsed = /^(?:\d+\.?\d*|\.\d+)$/.test(text) ? Number(text) : NaN;
      if (parsed === Number(displayValue(key, original[key]))) continue;
    }
    if (stepKeys.some((k) => key === k)) parsed = parseSteps(String(value));
    if (!validPresetValue(key, parsed)) {
      const range = numericRanges[key as keyof typeof numericRanges];
      errors.set(
        key,
        key === "fsrsParams6"
          ? "Enter 17, 19 or 21 comma-separated numbers, or clear to use defaults."
          : key === "historicalRetention"
            ? "Enter a percentage from 70 to 97."
            : isMultiplier(key)
              ? `Enter a multiplier from ${multiplierRanges[key][0]} to ${multiplierRanges[key][1]}.`
              : key in durationRanges
                ? "Enter seconds from 0 to 9999; 0 disables this timer."
                : range
                  ? `Enter a whole number from ${range[0]} to ${range[1]}.`
                  : key === "easyDaysPercentages"
                    ? "Choose a review load for each weekday."
                    : key === "ignoreRevlogsBeforeDate"
                      ? "Enter a valid date as YYYY-MM-DD, or leave blank."
                      : key === "paramSearch"
                        ? "Enter a valid search without null characters."
                        : "Use positive durations, such as 30s, 10m or 1d.",
      );
    } else if (JSON.stringify(parsed) !== JSON.stringify(original[key]))
      changed.push([key, parsed]);
  }
  return { changes: Object.fromEntries(changed) as Partial<PresetSettings>, errors };
}
