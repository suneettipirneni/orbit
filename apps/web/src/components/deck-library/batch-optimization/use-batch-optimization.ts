import { useReducer, useRef } from "react";
import type { Commands } from "@orbit/contracts";
import { request } from "../../../lib/api";
interface State {
  phase: "idle" | "running" | "ready" | "applying";
  result?: Commands["optimizeAllPresets"]["output"];
  error: string;
}
export function useBatchOptimization(
  deckId: number,
  busy: (value: boolean) => void,
  saved: () => void,
) {
  const [state, patch] = useReducer(
    (state: State, value: Partial<State>) => ({ ...state, ...value }),
    { phase: "idle", error: "" },
  );
  const active = useRef<string | null>(null);
  async function run() {
    if (active.current) return;
    const job = crypto.randomUUID().replaceAll("-", "");
    active.current = job;
    patch({ phase: "running", result: undefined, error: "" });
    busy(true);
    try {
      patch({ result: await request("optimizeAllPresets", { deckId, job }), phase: "ready" });
    } catch (error) {
      patch({
        phase: "idle",
        error: error instanceof Error ? error.message : "Optimization failed.",
      });
    } finally {
      active.current = null;
      busy(false);
    }
  }
  async function stop() {
    if (!active.current) return;
    try {
      await request("cancelPresetOptimization", { job: active.current });
    } catch (error) {
      patch({ error: error instanceof Error ? error.message : "Could not stop optimization." });
    }
  }
  async function apply() {
    if (!state.result || active.current) return;
    active.current = "applying";
    patch({ phase: "applying", error: "" });
    busy(true);
    try {
      await request("applyPresetBatch", { ticket: state.result.ticket });
      saved();
    } catch (error) {
      patch({
        phase: "ready",
        error: error instanceof Error ? error.message : "Could not apply parameters.",
      });
    } finally {
      active.current = null;
      busy(false);
    }
  }
  return { state, run, stop, apply };
}
