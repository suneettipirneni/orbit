import { useState } from "react";
import type { PresetWorkload } from "@orbit/contracts";
import { request } from "../../../lib/api";

interface State {
  key?: string;
  job?: string;
  costs?: Record<string, number>;
  error?: string;
}
export function useRetentionWorkload(setBusy: (busy: boolean) => void) {
  const [state, setState] = useState<State>({});
  return {
    state,
    async estimate(key: string, input: Omit<PresetWorkload, "job">) {
      const job = crypto.randomUUID().replaceAll("-", "");
      setState({ key, job });
      setBusy(true);
      try {
        const { costs } = await request("presetRetentionWorkload", { ...input, job });
        setState({ key, costs });
      } catch (error) {
        setState({ key, error: (error as Error).message });
      } finally {
        setBusy(false);
      }
    },
    async stop() {
      if (state.job) await request("cancelPresetOptimization", { job: state.job });
    },
  };
}
