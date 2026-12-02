import { useState } from "react";
import type {
  EvaluationResult,
  PresetEvaluation,
  OptimizationResult,
  PresetOptimization,
} from "@orbit/contracts";
import { request } from "../../../lib/api";

type State =
  | { phase: "idle" | "stopped" }
  | { phase: "running"; job: string }
  | { phase: "ready"; result: OptimizationResult }
  | { phase: "error"; message: string };

export interface EvaluationState {
  job?: string;
  saved?: EvaluationResult;
  staged?: EvaluationResult;
  message?: string;
}
export function usePresetOptimization(setBusy: (value: boolean) => void) {
  const [state, setState] = useState<State>({ phase: "idle" });
  const [evaluation, setEvaluation] = useState<EvaluationState>({});
  const id = state.phase === "ready" ? state.result.optimizationId : undefined;
  async function optimize(input: Omit<PresetOptimization, "job">) {
    const job = crypto.randomUUID().replaceAll("-", "");
    setState({ phase: "running", job });
    setEvaluation(({ saved }) => ({ saved }));
    setBusy(true);
    try {
      const result = await request("optimizeDeckPreset", { ...input, job });
      setState({ phase: "ready", result });
    } catch (error) {
      const message = (error as Error).message;
      setState(
        message === "Optimization stopped." ? { phase: "stopped" } : { phase: "error", message },
      );
    } finally {
      setBusy(false);
    }
  }
  async function evaluate(input: Omit<PresetEvaluation, "job" | "optimizationId">) {
    const job = crypto.randomUUID().replaceAll("-", "");
    setEvaluation((current) => ({ ...current, job, message: "Evaluating review history…" }));
    setBusy(true);
    try {
      const result = await request("evaluateDeckPreset", { ...input, job, optimizationId: id });
      setEvaluation(result);
    } catch (error) {
      const message = (error as Error).message;
      setEvaluation((current) => ({ ...current, job: undefined, message }));
    } finally {
      setBusy(false);
    }
  }
  async function stop() {
    const job = evaluation.job ?? (state.phase === "running" ? state.job : undefined);
    if (job) await request("cancelPresetOptimization", { job });
  }
  return {
    state,
    optimize,
    stop,
    evaluation,
    evaluate,
    id,
    reset() {
      setState({ phase: "idle" });
      setEvaluation({});
    },
  };
}
