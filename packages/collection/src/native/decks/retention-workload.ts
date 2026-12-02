import type { CoreCollection } from "@orbit/anki-core";
import { runFsrsJob } from "./fsrs-optimization.ts";

export async function retentionWorkload(
  core: CoreCollection,
  name: string,
  parameters: number[],
  signal?: AbortSignal,
) {
  const escaped = name.replace(/["\\]/g, (char) => "\\" + char);
  const result = await runFsrsJob<{ costs: Record<string, number> }>(
    core,
    "GetRetentionWorkload",
    {
      search: `preset:"${escaped}" -is:suspended`,
      w: parameters,
    },
    signal,
  );
  if (
    !Array.from({ length: 30 }, (_, i) => result.costs?.[String(i + 70)]).every(
      (cost) => typeof cost === "number" && Number.isFinite(cost) && cost > 0,
    )
  )
    throw Error("A workload comparison is unavailable for this preset’s current cards.");
  return result;
}
