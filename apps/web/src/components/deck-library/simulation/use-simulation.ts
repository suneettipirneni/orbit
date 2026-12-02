import { useReducer, useRef } from "react";
import type { PresetSimulation, SimulationResult } from "@orbit/contracts";
import { request } from "../../../lib/api";
interface State {
  job?: string;
  estimating?: boolean;
  stopping: boolean;
  error?: string;
  forecast?: { input: PresetSimulation; result: SimulationResult };
  estimate?: { input: PresetSimulation; retentionPercent: number };
}
export function useSimulation(setBusy: (busy: boolean) => void) {
  const pending = useRef(false);
  const [state, patch] = useReducer(
    (state: State, patch: Partial<State>) => ({ ...state, ...patch }),
    { stopping: false },
  );
  async function run(input: Omit<PresetSimulation, "job">, estimating = false) {
    if (pending.current) return;
    pending.current = true;
    const payload = { ...input, job: crypto.randomUUID().replaceAll("-", "") };
    patch({
      job: payload.job,
      estimating,
      stopping: false,
      error: undefined,
      ...(estimating ? { estimate: undefined } : { forecast: undefined }),
    });
    setBusy(true);
    try {
      if (estimating) {
        const result = await request("estimatePresetRetention", payload);
        patch({ estimate: { input: payload, ...result } });
      } else {
        const result = await request("simulateDeckPreset", payload);
        patch({ forecast: { input: payload, result } });
      }
    } catch (error) {
      patch({ error: (error as Error).message });
    } finally {
      pending.current = false;
      patch({ job: undefined, stopping: false });
      setBusy(false);
    }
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
