import type { BatchOptimizationRow } from "@orbit/contracts";
import { createHash } from "node:crypto";
import type { CoreCollection } from "@orbit/anki.js";
import { fitParameters, type FsrsConfig } from "./fsrs-optimization.ts";
import { ticketBook } from "./tickets.ts";

type Preset = { id: string; name: string; config: FsrsConfig & { relearnSteps: number[] } };
interface Source {
  /** Available deck configuration records. */
  allConfig: { config: Preset; useCount: number }[];
  /** Currently selected deck in the collection. */
  currentDeck: { configId: string; limits: object };
  /** Whether the FSRS scheduler is enabled. */
  fsrs: boolean;
  /** Whether to check the quality of fitted FSRS parameters. */
  fsrsHealthCheck: boolean;
  /** Enforce ancestor limits when studying a subdeck. */
  applyAllParentLimits: boolean;
  /** Allow new cards after reaching the review limit. */
  newCardsIgnoreReviewLimit: boolean;
  /** Custom program used to transform scheduling choices. */
  cardStateCustomizer: string;
}
const signature = (value: Source) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

/** Stage every preset, then save all successful changes as a single native undo step. */
export function batchOptimizationCommands(core: CoreCollection) {
  const tickets = ticketBook<{
    deckId: number;
    version: string;
    configs: Preset[];
    applied?: string;
  }>("Batch optimization");
  function read(deckId: number) {
    if (!core.invoke<{ normal?: object }>("GetDeck", { did: deckId }).normal)
      throw Error("Choose a regular deck before optimizing presets.");
    return core.invoke<Source>("GetDeckConfigsForUpdate", { did: deckId });
  }
  return {
    async optimizeAllPresets({ deckId }: { deckId: number }, signal?: AbortSignal) {
      const before = read(deckId);
      if (!before.fsrs) throw Error("Enable FSRS before optimizing all presets.");
      const rows: BatchOptimizationRow[] = [];
      const configs: Preset[] = [];
      for (const entry of before.allConfig) {
        signal?.throwIfAborted();
        const preset = entry.config;
        const row: BatchOptimizationRow = {
          id: Number(preset.id),
          name: preset.name,
          decks: entry.useCount,
          items: 0,
          status: "unchanged",
        };
        try {
          // Anki's batch operation disables the health check and uses saved scopes.
          const fit = await fitParameters(
            core,
            preset,
            preset.config.relearnSteps,
            false,
            signal,
            true,
          );
          row.items = fit.items;
          row.status = fit.params ? "optimized" : fit.items ? "unchanged" : "no-history";
          if (fit.params)
            configs.push({ ...preset, config: { ...preset.config, fsrsParams6: fit.params } });
        } catch (error) {
          signal?.throwIfAborted();
          row.status = "failed";
          row.error = error instanceof Error ? error.message : String(error);
        }
        rows.push(row);
      }
      signal?.throwIfAborted();
      if (signature(read(deckId)) !== signature(before))
        throw Error("Deck settings changed during optimization. Run it again.");
      return { ticket: tickets.issue({ deckId, version: signature(before), configs }), rows };
    },
    applyPresetBatch({ ticket }: { ticket: string }) {
      const plan = tickets.get(ticket);
      const current = read(plan.deckId);
      const version = signature(current);
      if (plan.applied === version) return null;
      if (plan.version !== version || plan.applied)
        throw Error("Deck settings changed. Optimize again before applying results.");
      {
        // The native update assigns the last config to targetDeckId. Preserve its
        // existing assignment even when only another preset gained new weights.
        const assigned = current.allConfig.find(
          (entry) => entry.config.id === current.currentDeck.configId,
        )!.config;
        const configs = plan.configs.filter((config) => config.id !== assigned.id);
        configs.push(plan.configs.find((config) => config.id === assigned.id) ?? assigned);
        core.invoke("UpdateDeckConfigs", {
          targetDeckId: plan.deckId,
          mode: "UPDATE_DECK_CONFIGS_MODE_NORMAL",
          configs,
          limits: current.currentDeck.limits,
          fsrs: current.fsrs,
          fsrsHealthCheck: current.fsrsHealthCheck,
          fsrsReschedule: false,
          recordFsrsOptimization: true,
          applyAllParentLimits: current.applyAllParentLimits,
          newCardsIgnoreReviewLimit: current.newCardsIgnoreReviewLimit,
          cardStateCustomizer: current.cardStateCustomizer,
        });
      }
      plan.applied = signature(read(plan.deckId));
      return null;
    },
  };
}
