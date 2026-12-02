import type { BatchOptimizationInput, BatchOptimizationRow } from "./batch.ts";
export * from "./batch.ts";
import { validEasyDays } from "./easy-days.ts";
export * from "./easy-days.ts";
import {
  validSimulationOptions,
  type SimulationOptions,
  type SimulationResult,
} from "./simulation.ts";
export * from "./simulation.ts";
import { presetChoices } from "./order.ts";
export { presetChoices } from "./order.ts";

export const trainingKeys = ["paramSearch", "ignoreRevlogsBeforeDate"] as const;
export const stepKeys = ["learnSteps", "relearnSteps"] as const;
export const advanceKeys = ["waitForAudio"] as const;
export const durationRanges = {
  secondsToShowQuestion: [0, 9999],
  secondsToShowAnswer: [0, 9999],
} as const;
export const timerKeys = ["showTimer", "stopTimerOnAnswer"] as const;
export const audioKeys = ["disableAutoplay", "skipQuestionWhenReplayingAnswer"] as const;
export const buryKeys = ["buryNew", "buryReviews", "buryInterdayLearning"] as const;
export const numericRanges = {
  capAnswerTimeToSecs: [1, 7200],
  leechThreshold: [1, 9999],
  graduatingIntervalGood: [1, 9999],
  graduatingIntervalEasy: [1, 9999],
  minimumLapseInterval: [1, 9999],
  maximumReviewInterval: [1, 36500],
} as const;
export const multiplierRanges = {
  initialEase: [1.31, 5],
  intervalMultiplier: [0.5, 2],
  hardMultiplier: [0.5, 1.3],
  easyMultiplier: [1, 5],
  lapseMultiplier: [0, 1],
} as const;
export function isMultiplier(key: string): key is keyof typeof multiplierRanges {
  return Object.hasOwn(multiplierRanges, key);
}
export type PresetSettings = {
  fsrsParams6: number[];
  easyDaysPercentages: number[];
  historicalRetention: number;
} & Record<(typeof trainingKeys)[number], string> &
  Record<(typeof stepKeys)[number], number[]> &
  Record<
    | (typeof buryKeys)[number]
    | (typeof audioKeys)[number]
    | (typeof timerKeys)[number]
    | (typeof advanceKeys)[number],
    boolean
  > &
  Record<
    keyof typeof numericRanges | keyof typeof multiplierRanges | keyof typeof durationRanges,
    number
  > &
  Record<keyof typeof presetChoices, string>;
export type PresetKey = keyof PresetSettings;
export interface StudyPreset {
  id: number;
  name: string;
  decks: number;
  retentionPercent: number;
  settings: PresetSettings;
}
export interface DeckPresets {
  daysSinceOptimization: number;
  subdecks: string[];
  ticket: string;
  deckName: string;
  assigned: number;
  fsrs: boolean;
  fsrsHealthCheck: boolean;
  deckRetentionPercent: number | null;
  presets: StudyPreset[];
}
export interface PresetChange {
  ticket: string;
  presetId: number;
  copyName?: string;
  rename?: string;
  restoreDefaults?: boolean;
  replacementPresetId?: number;
  preserveAssignment?: boolean;
  applyToChildren?: boolean;
  changes: Partial<PresetSettings>;
  fsrs?: boolean;
  fsrsHealthCheck?: boolean;
  fsrsReschedule?: boolean;
  optimizationId?: string;
  retentionPercent?: number;
  deckRetentionPercent?: number | null;
}
export interface PresetJob {
  ticket: string;
  job: string;
  presetId: number;
}
export interface PresetOptimization extends PresetJob {
  relearnSteps: number[];
}
export interface PresetSimulation extends PresetJob, SimulationOptions {}
export interface PresetEvaluation extends PresetJob {
  optimizationId?: string;
}
export interface PresetWorkload extends PresetEvaluation {
  parameters?: number[];
}
export interface EvaluationResult {
  logLoss: number;
  rmseBins: number;
}
export interface OptimizationResult {
  items: number;
  optimizationId?: string;
  healthCheckPassed?: boolean;
}
export interface PresetCommands {
  presetRetentionWorkload: { input: PresetWorkload; output: { costs: Record<string, number> } };
  optimizeAllPresets: {
    input: BatchOptimizationInput;
    output: { ticket: string; rows: BatchOptimizationRow[] };
  };
  applyPresetBatch: { input: { ticket: string }; output: null };
  estimatePresetRetention: { input: PresetSimulation; output: { retentionPercent: number } };
  simulateDeckPreset: { input: PresetSimulation; output: SimulationResult };
  evaluateDeckPreset: {
    input: PresetEvaluation;
    output: { saved: EvaluationResult; staged?: EvaluationResult };
  };
  optimizeDeckPreset: { input: PresetOptimization; output: OptimizationResult };
  cancelPresetOptimization: { input: { job: string }; output: null };
  deckPresets: { input: { deckId: number }; output: DeckPresets };
  saveDeckPreset: { input: PresetChange; output: null };
}
const isTicket = (id: unknown) => typeof id === "string" && /^[a-f0-9]{32}$/.test(id);
function validPresetJob(input: unknown): input is PresetJob {
  if (!input || typeof input !== "object") return false;
  const { ticket, job, presetId } = input as PresetJob;
  return isTicket(ticket) && isTicket(job) && Number.isSafeInteger(presetId) && presetId > 0;
}
export function validPresetOptimization(input: unknown): input is PresetOptimization {
  return (
    validPresetJob(input) &&
    "relearnSteps" in input &&
    validPresetValue("relearnSteps", input.relearnSteps)
  );
}
export function validPresetSimulation(input: unknown): input is PresetSimulation {
  return validPresetJob(input) && validSimulationOptions(input);
}
export function validPresetEvaluation(input: unknown): input is PresetEvaluation {
  return (
    validPresetJob(input) &&
    (!("optimizationId" in input) ||
      input.optimizationId === undefined ||
      isTicket(input.optimizationId))
  );
}
export function validPresetValue(key: string, value: unknown) {
  if (key === "fsrsParams6")
    return (
      Array.isArray(value) &&
      [0, 17, 19, 21].includes(value.length) &&
      value.every(
        (n) => typeof n === "number" && Number.isFinite(n) && Number.isFinite(Math.fround(n)),
      )
    );
  if (key === "historicalRetention")
    return typeof value === "number" && Number.isFinite(value) && value >= 0.7 && value <= 0.97;
  if (key === "easyDaysPercentages") return validEasyDays(value);
  if (key === "paramSearch") return typeof value === "string" && !value.includes("\0");
  if (key === "ignoreRevlogsBeforeDate")
    return (
      typeof value === "string" &&
      (value === "" ||
        (/^\d{4}-\d{2}-\d{2}$/.test(value) &&
          Number.isFinite(Date.parse(value)) &&
          new Date(value).toISOString().slice(0, 10) === value))
    );
  if (Object.hasOwn(durationRanges, key)) {
    const [min, max] = durationRanges[key as keyof typeof durationRanges];
    return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
  }
  if (isMultiplier(key)) {
    const [min, max] = multiplierRanges[key];
    return typeof value === "number" && value >= min && value <= max;
  }
  if (Object.hasOwn(numericRanges, key)) {
    const [min, max] = numericRanges[key as keyof typeof numericRanges];
    return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
  }
  if (Object.hasOwn(presetChoices, key))
    return presetChoices[key as keyof typeof presetChoices].some(
      (choice) => choice.value === value,
    );
  if ([...buryKeys, ...audioKeys, ...timerKeys, ...advanceKeys].some((k) => k === key))
    return typeof value === "boolean";
  if (stepKeys.some((k) => k === key))
    return (
      Array.isArray(value) &&
      value.every((n) => typeof n === "number" && Number.isFinite(n) && n > 0 && n <= 2 ** 31 / 60)
    );
  return false;
}
export function validRetentionPercent(value: unknown): value is number {
  return typeof value === "number" && value >= 70 && value <= 99;
}
export function validPresetChange(input: unknown): input is PresetChange {
  if (!input || typeof input !== "object") return false;
  const {
    ticket,
    presetId,
    copyName,
    applyToChildren,
    rename,
    restoreDefaults,
    replacementPresetId,
    preserveAssignment,
    changes,
    fsrs,
    fsrsHealthCheck,
    fsrsReschedule,
    optimizationId,
    retentionPercent,
    deckRetentionPercent,
  } = input as PresetChange;
  return (
    isTicket(ticket) &&
    (preserveAssignment === undefined || typeof preserveAssignment === "boolean") &&
    (!preserveAssignment ||
      [
        copyName,
        applyToChildren,
        fsrs,
        fsrsHealthCheck,
        fsrsReschedule,
        optimizationId,
        deckRetentionPercent,
      ].every((value) => value === undefined)) &&
    (replacementPresetId === undefined ||
      (Number.isSafeInteger(replacementPresetId) &&
        replacementPresetId > 0 &&
        replacementPresetId !== presetId &&
        presetId !== 1 &&
        !!changes &&
        Object.keys(changes).length === 0 &&
        [
          copyName,
          rename,
          applyToChildren,
          restoreDefaults,
          fsrs,
          fsrsHealthCheck,
          fsrsReschedule,
          optimizationId,
          retentionPercent,
          deckRetentionPercent,
        ].every((value) => value === undefined))) &&
    (restoreDefaults === undefined || typeof restoreDefaults === "boolean") &&
    (!restoreDefaults ||
      (!!changes &&
        Object.keys(changes).length === 0 &&
        [
          copyName,
          rename,
          applyToChildren,
          fsrs,
          fsrsHealthCheck,
          fsrsReschedule,
          optimizationId,
          retentionPercent,
          deckRetentionPercent,
        ].every((value) => value === undefined))) &&
    (applyToChildren === undefined || typeof applyToChildren === "boolean") &&
    (optimizationId === undefined || isTicket(optimizationId)) &&
    !(optimizationId !== undefined && changes && Object.hasOwn(changes, "fsrsParams6")) &&
    Number.isSafeInteger(presetId) &&
    presetId > 0 &&
    (copyName === undefined || rename === undefined) &&
    [copyName, rename].every(
      (name) =>
        name === undefined ||
        (typeof name === "string" &&
          !!name.trim() &&
          !Array.from(name).some((c) => c.charCodeAt(0) < 32)),
    ) &&
    (fsrs === undefined || typeof fsrs === "boolean") &&
    (fsrsHealthCheck === undefined || typeof fsrsHealthCheck === "boolean") &&
    (fsrsReschedule === undefined || typeof fsrsReschedule === "boolean") &&
    (retentionPercent === undefined || validRetentionPercent(retentionPercent)) &&
    (deckRetentionPercent == null || validRetentionPercent(deckRetentionPercent)) &&
    !!changes &&
    typeof changes === "object" &&
    !Array.isArray(changes) &&
    Object.entries(changes).every(([k, v]) => validPresetValue(k, v))
  );
}

export function validPresetWorkload(input: unknown): input is PresetWorkload {
  return (
    validPresetEvaluation(input) &&
    (!("parameters" in input) ||
      input.parameters === undefined ||
      (!input.optimizationId && validPresetValue("fsrsParams6", input.parameters)))
  );
}
