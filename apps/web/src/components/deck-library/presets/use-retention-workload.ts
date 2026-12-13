import type { RunAction } from "@orbit/react-hooks";
import { useOptimistic, useState } from "react";
import type { PresetWorkload } from "@orbit/contracts";
import { request } from "../../../lib/api";

interface State {
  key?: string;
  job?: string;
  costs?: Record<string, number>;
  error?: string;
}
export function useRetentionWorkload(runAction: RunAction) {
  const [saved, setState] = useState<State>({});
  const [state, show] = useOptimistic(saved);
  return {
    state,
    async estimate(key: string, input: Omit<PresetWorkload, "job">) {
      return runAction(async (signal) => {
        const job = crypto.randomUUID().replaceAll("-", "");
        show({ key, job });

        try {
          const { costs } = await request("presetRetentionWorkload", { ...input, job }, signal);
          setState({ key, costs });
        } catch (error) {
          setState({ key, error: (error as Error).message });
        }
      });
    },
    async stop() {
      if (state.job) await request("cancelPresetOptimization", { job: state.job });
    },
  };
}
