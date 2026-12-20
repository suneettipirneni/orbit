import type { RunAction } from "@orbit/react-hooks";
import { useOptimistic, useState } from "react";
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
  /** Identifies the in-progress job for cancellation. */
  job?: string;
  /** Saved searches available in the current profile. */
  saved?: EvaluationResult;
  /** Evaluation awaiting confirmation. */
  staged?: EvaluationResult;
  /** Text to present to the user. */
  message?: string;
}
export function usePresetOptimization(runAction: RunAction) {
  const [savedFit, setState] = useState<State>({ phase: "idle" });
  const [savedEvaluation, setEvaluation] = useState<EvaluationState>({});
  const [state, showFit] = useOptimistic(savedFit);
  const [evaluation, showEvaluation] = useOptimistic(savedEvaluation);
  const id = state.phase === "ready" ? state.result.optimizationId : undefined;
  async function optimize(input: Omit<PresetOptimization, "job">) {
    return runAction(async (signal) => {
      const job = crypto.randomUUID().replaceAll("-", "");
      showFit({ phase: "running", job });
      setEvaluation(({ saved }) => ({ saved }));

      try {
        const result = await request("optimizeDeckPreset", { ...input, job }, signal);
        setState({ phase: "ready", result });
      } catch (error) {
        const message = (error as Error).message;
        setState(
          message === "Optimization stopped." ? { phase: "stopped" } : { phase: "error", message },
        );
      }
    });
  }
  async function evaluate(input: Omit<PresetEvaluation, "job" | "optimizationId">) {
    return runAction(async (signal) => {
      const job = crypto.randomUUID().replaceAll("-", "");
      showEvaluation((current) => ({ ...current, job, message: "Evaluating review history…" }));

      try {
        const result = await request(
          "evaluateDeckPreset",
          { ...input, job, optimizationId: id },
          signal,
        );
        setEvaluation(result);
      } catch (error) {
        const message = (error as Error).message;
        setEvaluation((current) => ({ ...current, job: undefined, message }));
      }
    });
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
