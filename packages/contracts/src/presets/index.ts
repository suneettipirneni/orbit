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
  /** Identifier for this study preset. */
  id: number;
  /** Name identifying this study preset. */
  name: string;
  /** Number of decks in the current scope. */
  decks: number;
  /** Target recall rate as a percentage. */
  retentionPercent: number;
  /** Configuration saved for this operation. */
  settings: PresetSettings;
}
export interface DeckPresets {
  /** Days since the last FSRS parameter fit. */
  daysSinceOptimization: number;
  /** Subdecks included in this deck presets. */
  subdecks: string[];
  /** Opaque handle tying the request to its prepared state. */
  ticket: string;
  /** Name of the deck shown to the user. */
  deckName: string;
  /** Preset currently assigned to this deck. */
  assigned: number;
  /** Whether the FSRS scheduler is enabled. */
  fsrs: boolean;
  /** Whether to check the quality of fitted FSRS parameters. */
  fsrsHealthCheck: boolean;
  /** Retention override for this deck as a percentage. */
  deckRetentionPercent: number | null;
  /** Available scheduling presets. */
  presets: StudyPreset[];
}
export interface PresetChange {
  /** Opaque handle tying the request to its prepared state. */
  ticket: string;
  /** Identifier of the scheduling preset. */
  presetId: number;
  /** Name to give the duplicated preset. */
  copyName?: string;
  /** Proposed replacement name. */
  rename?: string;
  /** Restore the preset's default settings. */
  restoreDefaults?: boolean;
  /** Identifier of the replacement preset. */
  replacementPresetId?: number;
  /** Keep the existing deck-to-preset assignment. */
  preserveAssignment?: boolean;
  /** Propagate the preset to descendant decks. */
  applyToChildren?: boolean;
  /** Whether to show the change history. */
  changes: Partial<PresetSettings>;
  /** Whether the FSRS scheduler is enabled. */
  fsrs?: boolean;
  /** Whether to check the quality of fitted FSRS parameters. */
  fsrsHealthCheck?: boolean;
  /** Recalculate due dates after changing FSRS settings. */
  fsrsReschedule?: boolean;
  /** Identifies the fitted parameters returned by optimization. */
  optimizationId?: string;
  /** Target recall rate as a percentage. */
  retentionPercent?: number;
  /** Retention override for this deck as a percentage. */
  deckRetentionPercent?: number | null;
}
export interface PresetJob {
  /** Opaque handle tying the request to its prepared state. */
  ticket: string;
  /** Identifies the in-progress job for cancellation. */
  job: string;
  /** Identifier of the scheduling preset. */
  presetId: number;
}
export interface PresetOptimization extends PresetJob {
  /** Delays used after a failed review. */
  relearnSteps: number[];
}
export interface PresetSimulation extends PresetJob, SimulationOptions {}
export interface PresetEvaluation extends PresetJob {
  /** Identifies the fitted parameters returned by optimization. */
  optimizationId?: string;
}
export interface PresetWorkload extends PresetEvaluation {
  /** Weights used for scheduling calculations. */
  parameters?: number[];
}
export interface EvaluationResult {
  /** Logarithmic loss of the model's recall predictions. */
  logLoss: number;
  /** Root mean squared error across prediction bins. */
  rmseBins: number;
}
export interface OptimizationResult {
  /** Number of items in the current scope. */
  items: number;
  /** Identifies the fitted parameters returned by optimization. */
  optimizationId?: string;
  /** Whether the fitted parameters passed validation. */
  healthCheckPassed?: boolean;
}
export interface PresetCommands {
  /** Request preset retention workload. */
  presetRetentionWorkload: { input: PresetWorkload; output: { costs: Record<string, number> } };
  /** Optimize all presets. */
  optimizeAllPresets: {
    input: BatchOptimizationInput;
    output: { ticket: string; rows: BatchOptimizationRow[] };
  };
  /** Apply preset batch. */
  applyPresetBatch: { input: { ticket: string }; output: null };
  /** Estimate preset retention. */
  estimatePresetRetention: { input: PresetSimulation; output: { retentionPercent: number } };
  /** Simulate deck preset. */
  simulateDeckPreset: { input: PresetSimulation; output: SimulationResult };
  /** Evaluate deck preset. */
  evaluateDeckPreset: {
    input: PresetEvaluation;
    output: { saved: EvaluationResult; staged?: EvaluationResult };
  };
  /** Optimize deck preset. */
  optimizeDeckPreset: { input: PresetOptimization; output: OptimizationResult };
  /** Cancel preset optimization. */
  cancelPresetOptimization: { input: { job: string }; output: null };
  /** Request deck presets. */
  deckPresets: { input: { deckId: number }; output: DeckPresets };
  /** Save deck preset. */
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
