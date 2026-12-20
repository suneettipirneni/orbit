import type { EvaluationResult } from "@orbit/contracts";
import type { CoreCollection } from "@orbit/anki.js";

export interface FsrsConfig {
  /** Target probability of successful recall. */
  desiredRetention: number;
  /** Fitted weights for this FSRS model version. */
  fsrsParams6: number[];
  /** Fitted weights for this FSRS model version. */
  fsrsParams5: number[];
  /** Fitted weights for this FSRS model version. */
  fsrsParams4: number[];
  /** Search restricting the history used for parameter fitting. */
  paramSearch: string;
  /** Exclude earlier reviews from parameter fitting. */
  ignoreRevlogsBeforeDate: string;
}

export async function fitParameters(
  core: CoreCollection,
  preset: { name: string; config: FsrsConfig },
  steps: number[],
  healthCheck: boolean,
  signal?: AbortSignal,
  countAllRelearningSteps = false,
) {
  const { params: currentParams, ...scope } = evaluationInput(preset);
  let elapsed = 0;
  let shortSteps = 0;
  for (const minutes of steps) {
    elapsed += minutes;
    if (elapsed >= 1440) break;
    shortSteps++;
  }
  const result = await runFsrsJob<{
    params: number[];
    fsrsItems: number;
    healthCheckPassed?: boolean;
  }>(
    core,
    "ComputeFsrsParams",
    {
      ...scope,
      currentParams,
      numOfRelearningSteps: countAllRelearningSteps ? steps.length : shortSteps,
      healthCheck,
    },
    signal,
  );
  const changed =
    result.fsrsItems > 0 &&
    result.params.length > 0 &&
    (currentParams.length !== result.params.length ||
      result.params.some((n, i) => n.toFixed(4) !== currentParams[i].toFixed(4)));
  return {
    items: result.fsrsItems,
    params: changed ? result.params : undefined,
    healthCheckPassed: result.healthCheckPassed,
  };
}

function evaluationInput(preset: { name: string; config: FsrsConfig }) {
  const config = preset.config;
  const escaped = preset.name.replace(/["\\]/g, (char) => "\\" + char);
  return {
    search: config.paramSearch || 'preset:"' + escaped + '" -is:suspended',
    ignoreRevlogsBeforeMs: config.ignoreRevlogsBeforeDate
      ? Date.parse(config.ignoreRevlogsBeforeDate)
      : 0,
    params:
      [config.fsrsParams6, config.fsrsParams5, config.fsrsParams4].find(
        (params) => params?.length,
      ) ?? [],
  };
}
export function evaluateParameters(
  core: CoreCollection,
  preset: { name: string; config: FsrsConfig },
  staged?: number[],
  signal?: AbortSignal,
) {
  const input = evaluationInput(preset);
  return runFsrsJob<EvaluationResult>(
    core,
    "EvaluateParamsLegacy",
    { ...input, params: staged ?? input.params },
    signal,
  );
}
export async function runFsrsJob<Result>(
  core: CoreCollection,
  method: string,
  input: object,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  // The backend clears its progress state when training begins. Keep an early
  // stop request asserted until the matching computation has actually settled.
  let retry: ReturnType<typeof setInterval> | undefined;
  const abort = () => {
    core.invoke("SetWantsAbort");
    retry = setInterval(() => core.invoke("SetWantsAbort"), 150);
  };
  signal?.addEventListener("abort", abort, { once: true });
  try {
    return await core.invokeAsync<Result>(method, input);
  } finally {
    clearInterval(retry);
    signal?.removeEventListener("abort", abort);
    signal?.throwIfAborted();
  }
}
