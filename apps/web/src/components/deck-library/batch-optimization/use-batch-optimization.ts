import type { RunAction } from "@orbit/react-hooks";
import { useReducer, useOptimistic } from "react";
import type { Commands } from "@orbit/contracts";
import { request } from "../../../lib/api";
interface State {
  phase: "idle" | "running" | "ready" | "applying";
  job?: string;
  result?: Commands["optimizeAllPresets"]["output"];
  error: string;
}
export function useBatchOptimization(deckId: number, runAction: RunAction, saved: () => void) {
  const [confirmed, patch] = useReducer(
    (state: State, value: Partial<State>) => ({ ...state, ...value }),
    { phase: "idle", error: "" },
  );
  const [state, show] = useOptimistic(confirmed);
  async function run() {
    return runAction(async (signal) => {
      const job = crypto.randomUUID().replaceAll("-", "");
      show({ job, phase: "running", result: undefined, error: "" });

      try {
        patch({
          result: await request("optimizeAllPresets", { deckId, job }, signal),
          phase: "ready",
        });
      } catch (error) {
        patch({
          phase: "idle",
          error: error instanceof Error ? error.message : "Optimization failed.",
        });
      }
    });
  }
  async function stop() {
    if (!state.job) return;
    try {
      await request("cancelPresetOptimization", { job: state.job });
    } catch (error) {
      patch({ error: error instanceof Error ? error.message : "Could not stop optimization." });
    }
  }
  async function apply() {
    const result = state.result;
    if (!result) return;
    return runAction(async (signal) => {
      show({ ...state, phase: "applying", error: "" });

      try {
        await request("applyPresetBatch", { ticket: result.ticket }, signal);
        saved();
      } catch (error) {
        patch({
          phase: "ready",
          error: error instanceof Error ? error.message : "Could not apply parameters.",
        });
      }
    });
  }
  return { state, run, stop, apply };
}
