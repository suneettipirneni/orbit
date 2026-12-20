import { withCleanup } from "@orbit/react-hooks";
import type { RunAction } from "@orbit/react-hooks";
import { useOptimistic, useReducer } from "react";
import type { PresetSimulation, SimulationResult } from "@orbit/contracts";
import { request } from "../../../lib/api";
interface State {
  /** Identifies the in-progress job for cancellation. */
  job?: string;
  /** Whether the estimate is being calculated. */
  estimating?: boolean;
  /** Whether a stop request is awaiting confirmation. */
  stopping: boolean;
  /** Failure to report for the current operation. */
  error?: string;
  /** Estimated workload for upcoming study days. */
  forecast?: { input: PresetSimulation; result: SimulationResult };
  /** Simulation inputs paired with their latest estimate. */
  estimate?: { input: PresetSimulation; retentionPercent: number };
}
export function useSimulation(runAction: RunAction) {
  const [confirmed, patch] = useReducer(
    (state: State, patch: Partial<State>) => ({ ...state, ...patch }),
    { stopping: false },
  );
  const [state, showJob] = useOptimistic(confirmed, (current: State, job: Partial<State>) => ({
    ...current,
    ...job,
  }));
  async function run(input: Omit<PresetSimulation, "job">, estimating = false) {
    return runAction(async (signal) => {
      const payload = { ...input, job: crypto.randomUUID().replaceAll("-", "") };
      patch({ error: undefined });
      showJob({
        job: payload.job,
        estimating,

        ...(estimating ? { estimate: undefined } : { forecast: undefined }),
      });

      await withCleanup(
        async () => {
          try {
            if (estimating) {
              const result = await request("estimatePresetRetention", payload, signal);
              patch({ estimate: { input: payload, ...result } });
            } else {
              const result = await request("simulateDeckPreset", payload, signal);
              patch({ forecast: { input: payload, result } });
            }
          } catch (error) {
            patch({ error: (error as Error).message });
          }
        },
        () => {
          patch({ job: undefined, stopping: false });
        },
      );
    });
  }
  async function stop() {
    if (!state.job) return;
    patch({ stopping: true });
    try {
      await request("cancelPresetOptimization", { job: state.job });
    } catch (error) {
      patch({ stopping: false, error: (error as Error).message });
    }
  }
  return { ...state, run, stop };
}
