import { retentionWorkload } from "./retention-workload.ts";
import { presetBranch } from "./preset-branch.ts";
import { presetMembership } from "./preset-membership.ts";
import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { CoreCollection } from "@orbit/anki.js";
import { foldAnkiName } from "@orbit/anki.js/node";
import {
  buryKeys,
  audioKeys,
  timerKeys,
  advanceKeys,
  durationRanges,
  numericRanges,
  multiplierRanges,
  presetChoices,
  stepKeys,
  trainingKeys,
  validPresetChange,
  validPresetOptimization,
  validPresetEvaluation,
  validPresetWorkload,
  type PresetWorkload,
  validPresetSimulation,
  type PresetSimulation,
  type PresetEvaluation,
  type PresetJob,
  type PresetOptimization,
  type PresetChange,
  type PresetSettings,
} from "@orbit/contracts";
import { ticketBook } from "./tickets.ts";
import { evaluateParameters, fitParameters, type FsrsConfig } from "./fsrs-optimization.ts";

import { simulateDeck, estimateRetention } from "./fsrs-simulation.ts";

interface Config {
  /** Identifier for this presets. */
  id: string;
  /** Name identifying this presets. */
  name: string;
  /** Configuration supplied by the collection. */
  config: PresetSettings & FsrsConfig;
}
interface Source {
  /** Days since the last FSRS parameter fit. */
  daysSinceLastFsrsOptimize: number;
  /** Initial settings for newly created entries. */
  defaults: Config;
  /** Currently selected deck in the collection. */
  currentDeck: { name: string; configId: string; limits: { desiredRetention?: number } };
  /** Available deck configuration records. */
  allConfig: { config: Config; useCount: number }[];
  /** Whether the FSRS scheduler is enabled. */
  fsrs: boolean;
  /** Whether to check the quality of fitted FSRS parameters. */
  fsrsHealthCheck: boolean;
  /** Custom program used to transform scheduling choices. */
  cardStateCustomizer: string;
  /** Enforce ancestor limits when studying a subdeck. */
  applyAllParentLimits: boolean;
  /** Allow new cards after reaching the review limit. */
  newCardsIgnoreReviewLimit: boolean;
}
function percent(fraction: number) {
  return Number((fraction * 100).toFixed(4));
}
function version(entry: Source["allConfig"][number]) {
  return createHash("sha256").update(JSON.stringify(entry)).digest("hex");
}
function read(core: CoreCollection, id: number) {
  if (!core.invoke<{ normal?: object }>("GetDeck", { did: id }).normal)
    throw Error("Choose a regular deck to edit its preset.");
  return core.invoke<Source>("GetDeckConfigsForUpdate", { did: id });
}
const keys = [
  "fsrsParams6",
  "historicalRetention",
  "easyDaysPercentages",
  ...trainingKeys,
  ...stepKeys,
  ...buryKeys,
  ...audioKeys,
  ...timerKeys,
  ...advanceKeys,
  ...Object.keys(durationRanges),
  ...Object.keys(numericRanges),
  ...Object.keys(multiplierRanges),
  ...Object.keys(presetChoices),
] as (keyof PresetSettings)[];
interface Plan {
  /** Entries belonging to the selected set. */
  membership: Map<number, string[]>;
  /** Selected subtree and its descendants. */
  branch: ReturnType<typeof presetBranch>;
  /** Identifier for this plan. */
  id: number;
  /** Preset currently assigned to this deck. */
  assigned: string;
  /** Whether the FSRS scheduler is enabled. */
  fsrs: boolean;
  /** Whether to check the quality of fitted FSRS parameters. */
  fsrsHealthCheck: boolean;
  /** Desired retention override for this deck. */
  deckRetention?: number;
  /** Historical versions available for comparison. */
  versions: Map<number, string>;
  /** Parameters fitted for the selected preset. */
  fit?: { id: string; params: number[]; steps: number[] };
  /** Outcome recorded when applying the change. */
  applied?: {
    branch?: ReturnType<typeof presetBranch>;
    input: PresetChange;
    assigned: string;
    version: string;
    editedVersion?: string | null;
    fsrs: boolean;
    fsrsHealthCheck: boolean;
    deckRetention?: number;
  };
}
export function presetCommands(core: CoreCollection) {
  const tickets = ticketBook<Plan>("Deck options");
  function loadAssigned(input: PresetJob) {
    const plan = tickets.get(input.ticket);
    const data = read(core, plan.id);
    const entry = data.allConfig.find((e) => Number(e.config.id) === input.presetId);
    if (
      plan.applied ||
      !entry ||
      entry.config.id !== plan.assigned ||
      data.currentDeck.configId !== plan.assigned ||
      data.fsrs !== plan.fsrs ||
      data.fsrsHealthCheck !== plan.fsrsHealthCheck ||
      version(entry) !== plan.versions.get(input.presetId)
    )
      throw Error("The deck or its preset changed. Reopen Deck options.");
    return { plan, data, entry };
  }
  return {
    async presetRetentionWorkload(input: PresetWorkload, signal?: AbortSignal) {
      if (!validPresetWorkload(input)) throw Error("Check the preset and FSRS parameters.");
      const { plan, entry } = loadAssigned(input);
      if (input.optimizationId && plan.fit?.id !== input.optimizationId)
        throw Error("Optimize again to estimate these parameters.");
      return retentionWorkload(
        core,
        entry.config.name,
        input.parameters ??
          (input.optimizationId ? plan.fit!.params : entry.config.config.fsrsParams6),
        signal,
      );
    },
    async estimatePresetRetention(input: PresetSimulation, signal?: AbortSignal) {
      if (!validPresetSimulation(input)) throw Error("Check the simulation settings.");
      const { plan } = loadAssigned(input);
      return estimateRetention(core, { ...input, deckId: plan.id }, signal);
    },
    async simulateDeckPreset(input: PresetSimulation, signal?: AbortSignal) {
      if (!validPresetSimulation(input)) throw Error("Check the simulation settings.");
      const { plan } = loadAssigned(input);
      return simulateDeck(core, { ...input, deckId: plan.id }, signal);
    },
    async evaluateDeckPreset(input: PresetEvaluation, signal?: AbortSignal) {
      if (!validPresetEvaluation(input)) throw Error("Check the selected preset.");
      const { plan, entry } = loadAssigned(input);
      if (input.optimizationId && plan.fit?.id !== input.optimizationId)
        throw Error("Optimize again to evaluate these parameters.");
      const saved = await evaluateParameters(core, entry.config, undefined, signal);
      const staged =
        input.optimizationId && plan.fit
          ? await evaluateParameters(core, entry.config, plan.fit.params, signal)
          : undefined;
      return { saved, staged };
    },
    async optimizeDeckPreset(input: PresetOptimization, signal?: AbortSignal) {
      if (!validPresetOptimization(input)) throw Error("Check the preset and relearning steps.");
      const { plan, data, entry } = loadAssigned(input);
      const { items, params, healthCheckPassed } = await fitParameters(
        core,
        entry.config,
        input.relearnSteps,
        data.fsrsHealthCheck,
        signal,
      );
      plan.fit = params
        ? { id: randomUUID().replaceAll("-", ""), params, steps: input.relearnSteps }
        : undefined;
      return { items, healthCheckPassed, optimizationId: plan.fit?.id };
    },
    deckPresets({ deckId }: { deckId: number }) {
      const { currentDeck, allConfig, fsrs, fsrsHealthCheck, daysSinceLastFsrsOptimize } = read(
        core,
        deckId,
      );
      const branch = presetBranch(core, deckId);
      const ticket = tickets.issue({
        membership: presetMembership(core),
        branch,
        id: deckId,
        assigned: currentDeck.configId,
        fsrs,
        fsrsHealthCheck,
        deckRetention: currentDeck.limits.desiredRetention,
        versions: new Map(allConfig.map((e) => [Number(e.config.id), version(e)])),
      });
      return {
        ticket,
        daysSinceOptimization: daysSinceLastFsrsOptimize ?? 0,
        deckName: currentDeck.name,
        subdecks: branch.children.map((deck) => deck.name),
        assigned: Number(currentDeck.configId),
        fsrs,
        fsrsHealthCheck,
        deckRetentionPercent:
          currentDeck.limits.desiredRetention == null
            ? null
            : percent(currentDeck.limits.desiredRetention),
        presets: allConfig.map(({ config, useCount }) => ({
          id: Number(config.id),
          name: config.name,
          decks: useCount,
          retentionPercent: percent(config.config.desiredRetention),
          settings: Object.fromEntries(
            keys.map((key) => [key, config.config[key]]),
          ) as PresetSettings,
        })),
      };
    },
    saveDeckPreset(input: PresetChange) {
      if (!validPresetChange(input)) throw Error("Check the preset settings.");
      const plan = tickets.get(input.ticket);
      const data = read(core, plan.id);
      const {
        allConfig,
        currentDeck,
        fsrs,
        fsrsHealthCheck,
        applyAllParentLimits,
        newCardsIgnoreReviewLimit,
        cardStateCustomizer,
      } = data;
      const entry = allConfig.find((e) => Number(e.config.id) === input.presetId);
      const assigned = allConfig.find((e) => e.config.id === currentDeck.configId);
      if (
        plan.applied &&
        isDeepStrictEqual(plan.applied.input, input) &&
        plan.applied.assigned === currentDeck.configId &&
        plan.applied.fsrs === fsrs &&
        plan.applied.fsrsHealthCheck === fsrsHealthCheck &&
        (!input.applyToChildren ||
          isDeepStrictEqual(plan.applied.branch, presetBranch(core, plan.id))) &&
        plan.applied.deckRetention === currentDeck.limits.desiredRetention &&
        assigned &&
        (!input.preserveAssignment ||
          (entry ? version(entry) : null) === plan.applied.editedVersion) &&
        version(assigned) === plan.applied.version
      )
        return null;
      if (
        plan.applied ||
        !entry ||
        currentDeck.configId !== plan.assigned ||
        fsrs !== plan.fsrs ||
        (input.fsrsHealthCheck !== undefined && fsrsHealthCheck !== plan.fsrsHealthCheck) ||
        (input.deckRetentionPercent !== undefined &&
          plan.deckRetention !== currentDeck.limits.desiredRetention) ||
        version(entry) !== plan.versions.get(input.presetId)
      )
        throw Error("The deck or its preset changed. Reopen Deck options.");
      if (input.applyToChildren && !isDeepStrictEqual(plan.branch, presetBranch(core, plan.id)))
        throw Error("The deck or its subdecks changed. Reopen Deck options.");
      let config = entry.config;
      if (
        input.preserveAssignment &&
        (entry.useCount !== 0 ||
          config.id === plan.assigned ||
          !assigned ||
          version(assigned) !== plan.versions.get(Number(assigned.config.id)))
      )
        throw Error(
          "Only an unused preset can be edited without assigning it. Reopen Deck options.",
        );
      if (input.replacementPresetId !== undefined) {
        const replacement = allConfig.find(
          (e) => Number(e.config.id) === input.replacementPresetId,
        );
        if (
          (!input.preserveAssignment && config.id !== plan.assigned) ||
          !replacement ||
          version(replacement) !== plan.versions.get(input.replacementPresetId) ||
          !isDeepStrictEqual(
            presetMembership(core).get(input.presetId),
            plan.membership.get(input.presetId),
          )
        )
          throw Error("The preset or its assigned decks changed. Reopen Deck options.");
        config = replacement.config;
      }
      if (input.restoreDefaults) {
        if (!input.preserveAssignment && config.id !== plan.assigned)
          throw Error("Apply this preset before restoring its defaults.");
        config.config = structuredClone(data.defaults.config);
        config.config.fsrsParams6 = [];
        config.config.fsrsParams5 = [];
        config.config.fsrsParams4 = [];
      }
      if (input.changes.paramSearch?.trim())
        core.invoke("BuildSearchString", { parsableText: input.changes.paramSearch });
      if (input.optimizationId) {
        const fit = plan.fit;
        if (
          !fit ||
          fit.id !== input.optimizationId ||
          config.id !== plan.assigned ||
          input.copyName !== undefined ||
          (input.fsrsHealthCheck ?? fsrsHealthCheck) !== plan.fsrsHealthCheck ||
          !(input.fsrs ?? fsrs) ||
          trainingKeys.some(
            (key) => input.changes[key] !== undefined && input.changes[key] !== config.config[key],
          ) ||
          !isDeepStrictEqual(fit.steps, input.changes.relearnSteps ?? config.config.relearnSteps)
        )
          throw Error(
            "Optimize again for the selected preset, training history and relearning steps.",
          );
        config.config.fsrsParams6 = fit.params;
      }
      const nameChange = input.copyName ?? input.rename;
      if (nameChange !== undefined) {
        const name = nameChange.trim().normalize("NFC");
        if (
          allConfig.some(
            (e) =>
              (input.copyName !== undefined || e.config.id !== config.id) &&
              foldAnkiName(e.config.name) === foldAnkiName(name),
          )
        )
          throw Error("A preset with that name already exists.");
        config.name = name;
        if (input.copyName !== undefined) config.id = "0";
      }
      const enabled = input.fsrs ?? fsrs;
      if (input.fsrsReschedule && !enabled) throw Error("Enable FSRS before rescheduling cards.");
      if (
        !enabled &&
        (input.retentionPercent !== undefined || input.deckRetentionPercent !== undefined)
      )
        throw Error("Enable FSRS before changing retention.");
      if (input.retentionPercent !== undefined)
        config.config.desiredRetention = input.retentionPercent / 100;
      if (input.deckRetentionPercent === null) delete currentDeck.limits.desiredRetention;
      else if (input.deckRetentionPercent !== undefined)
        currentDeck.limits.desiredRetention = input.deckRetentionPercent / 100;
      Object.assign(config.config, input.changes);
      config.config.paramSearch = config.config.paramSearch.trim();
      core.invoke("UpdateDeckConfigs", {
        targetDeckId: plan.id,
        mode: input.applyToChildren
          ? "UPDATE_DECK_CONFIGS_MODE_APPLY_TO_CHILDREN"
          : "UPDATE_DECK_CONFIGS_MODE_NORMAL",
        configs: input.preserveAssignment
          ? input.replacementPresetId === undefined
            ? [config, assigned!.config]
            : [assigned!.config]
          : [config],
        removedConfigIds: input.replacementPresetId === undefined ? [] : [input.presetId],
        limits: currentDeck.limits,
        fsrs: enabled,
        fsrsReschedule: input.fsrsReschedule ?? false,
        fsrsHealthCheck: input.fsrsHealthCheck ?? fsrsHealthCheck,
        applyAllParentLimits,
        newCardsIgnoreReviewLimit,
        cardStateCustomizer,
      });
      const saved = read(core, plan.id);
      const selected = saved.allConfig.find((e) => e.config.id === saved.currentDeck.configId)!;
      const edited = saved.allConfig.find((e) => Number(e.config.id) === input.presetId);
      plan.applied = {
        branch: input.applyToChildren ? presetBranch(core, plan.id) : undefined,
        input,
        fsrs: saved.fsrs,
        fsrsHealthCheck: saved.fsrsHealthCheck,
        deckRetention: saved.currentDeck.limits.desiredRetention,
        assigned: selected.config.id,
        version: version(selected),
        editedVersion: input.preserveAssignment ? (edited ? version(edited) : null) : undefined,
      };
      return null;
    },
  };
}
