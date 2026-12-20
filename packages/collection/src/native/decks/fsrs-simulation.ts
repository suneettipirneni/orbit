import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCollection, type CoreCollection } from "@orbit/anki.js";
import { runFsrsJob, type FsrsConfig } from "./fsrs-optimization.ts";

import {
  validSimulationOptions,
  type SimulationOptions as ForecastOptions,
  type SimulationResult,
} from "@orbit/contracts";
export type { SimulationResult } from "@orbit/contracts";
export interface SimulationOptions extends ForecastOptions {
  /** Identifier of the deck in the collection. */
  deckId: number;
}
interface SimulationConfig extends FsrsConfig {
  /** Upper bound on the review interval in days. */
  maximumReviewInterval: number;
  /** Order in which due cards are presented. */
  reviewOrder: string;
  /** Assumed recall rate for older review history. */
  historicalRetention: number;
  /** Delays between initial learning steps. */
  learnSteps: number[];
  /** Delays used after a failed review. */
  relearnSteps: number[];
  /** Relative workload weights for each weekday. */
  easyDaysPercentages: number[];
  /** How to handle a card that reaches the leech threshold. */
  leechAction: string;
  /** Lapses required before a card is treated as a leech. */
  leechThreshold: number;
}
function shortSteps(steps: number[]) {
  let elapsed = 0,
    count = 0;
  for (const step of steps) {
    elapsed += step;
    if (elapsed >= 1440) break;
    count++;
  }
  return count;
}

/** Simulations run against a consistent SQLite snapshot: Anki may fill missing memory states. */
export async function simulateDeck(
  core: CoreCollection,
  input: SimulationOptions,
  signal?: AbortSignal,
): Promise<SimulationResult> {
  return runForecast<SimulationResult>(core, input, "SimulateFsrsReview", signal);
}

export async function estimateRetention(
  core: CoreCollection,
  input: SimulationOptions,
  signal?: AbortSignal,
) {
  const result = await runForecast<{ optimalRetention: number }>(
    core,
    input,
    "ComputeOptimalRetention",
    signal,
  );
  if (
    !Number.isFinite(result.optimalRetention) ||
    result.optimalRetention < 0.7 - 1e-6 ||
    result.optimalRetention > 0.95 + 1e-6
  )
    throw Error("The optimizer did not return a valid retention estimate.");
  // The protobuf value is f32: the native 0.7 boundary can arrive as 0.699999988.
  return {
    retentionPercent: Math.min(95, Math.max(70, Math.round(result.optimalRetention * 10000) / 100)),
  };
}

async function runForecast<T>(
  core: CoreCollection,
  input: SimulationOptions,
  method: "SimulateFsrsReview" | "ComputeOptimalRetention",
  signal?: AbortSignal,
): Promise<T> {
  if (!validSimulationOptions(input) || !Number.isSafeInteger(input.deckId) || input.deckId < 1)
    throw Error("Check the simulation days, card counts, limits and retention.");
  signal?.throwIfAborted();
  if (!core.invoke<{ normal?: object }>("GetDeck", { did: input.deckId }).normal)
    throw Error("Choose a regular deck to simulate.");
  const data = core.invoke<{
    currentDeck: { name: string; configId: string };
    allConfig: { config: { id: string; config: SimulationConfig } }[];
    newCardsIgnoreReviewLimit: boolean;
  }>("GetDeckConfigsForUpdate", { did: input.deckId });
  const preset = data.allConfig.find((entry) => entry.config.id === data.currentDeck.configId)
    ?.config.config;
  if (!preset) throw Error("The deck preset is unavailable.");
  const folder = await mkdtemp(join(tmpdir(), "orbit-fsrs-simulation-"));
  try {
    signal?.throwIfAborted();
    const path = join(folder, "collection.anki2");
    core.query("VACUUM INTO ?", [path]);
    using snapshot = openCollection(path);
    return await runFsrsJob<T>(
      snapshot,
      method,
      {
        params:
          [preset.fsrsParams6, preset.fsrsParams5, preset.fsrsParams4].find((p) => p.length) ?? [],
        desiredRetention: input.retentionPercent / 100,
        deckSize: input.additionalCards,
        daysToSimulate: input.days,
        newLimit: input.newPerDay,
        reviewLimit: input.reviewsPerDay,
        maxInterval: preset.maximumReviewInterval,
        search: input.includeExisting
          ? 'deck:"' + data.currentDeck.name.replace(/["\\]/g, (char) => "\\" + char) + '"'
          : "cid:0",
        newCardsIgnoreReviewLimit: data.newCardsIgnoreReviewLimit,
        easyDaysPercentages: preset.easyDaysPercentages,
        reviewOrder: preset.reviewOrder,
        ...(preset.leechAction === "LEECH_ACTION_SUSPEND"
          ? { suspendAfterLapseCount: preset.leechThreshold }
          : {}),
        historicalRetention: preset.historicalRetention,
        learningStepCount: shortSteps(preset.learnSteps),
        relearningStepCount: shortSteps(preset.relearnSteps),
      },
      signal,
    );
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
