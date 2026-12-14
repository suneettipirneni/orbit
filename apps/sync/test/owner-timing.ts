import { setImmediate as yieldToOwner } from "node:timers/promises";
import type { replica } from "../../../packages/collection/src/native/orbit-sync.ts";

// Measure only the native call. The event loop and any waiting commands
// get a turn before the next batch, as in the desktop collection worker.
export function timeSlices(samples: number[]): NonNullable<Parameters<typeof replica>[2]> {
  return async (work) => {
    const start = performance.now();
    const result = work();
    samples.push(performance.now() - start);
    await yieldToOwner();
    return result;
  };
}
