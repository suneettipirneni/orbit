import { getQuickJS } from "quickjs-emscripten";

const engine = await getQuickJS();
import { schedulingProgram, type SchedulingStates } from "../../../scheduling/program.ts";
export type { SchedulingStates } from "../../../scheduling/program.ts";

/** Executes collection-provided rules without host functions, module loaders or I/O. */
export function transformScheduling(
  source: string,
  states: SchedulingStates,
  context: object,
  customData: string,
): SchedulingStates {
  const runtime = engine.newRuntime();
  runtime.setMemoryLimit(16 * 1024 * 1024);
  runtime.setMaxStackSize(512 * 1024);
  const deadline = performance.now() + 2000;
  let interrupts = 0;
  runtime.setInterruptHandler(() => ++interrupts > 1000 || performance.now() >= deadline);
  const vm = runtime.newContext();
  try {
    // JSON is the only boundary in either direction. Each rating receives its own
    // parsed copy, matching Anki's applyStateTransform contract.
    const result = vm.evalCode(
      schedulingProgram(source, states, context, customData),
      "custom-scheduling.js",
    );
    if (result.error) {
      const error = vm.dump(result.error);
      result.error.dispose();
      throw Error(error?.message ?? "Invalid scheduling script.");
    }
    try {
      let jobCount = 0;
      while (runtime.hasPendingJob()) {
        if (++jobCount > 10000 || performance.now() >= deadline)
          throw Error("Scheduling script exceeded its time limit.");
        const jobs = runtime.executePendingJobs(1);
        if (jobs.error) {
          const error = vm.dump(jobs.error);
          jobs.error.dispose();
          throw Error(error?.message ?? "Scheduling script failed.");
        }
      }
      const settled = vm.getPromiseState(result.value);
      if (settled.type === "pending") throw Error("Scheduling script did not finish.");
      if (settled.type === "rejected") {
        const error = vm.dump(settled.error);
        settled.error.dispose();
        throw Error(error?.message ?? "Scheduling script failed.");
      }
      try {
        const json = vm.getString(settled.value);
        const output = JSON.parse(json) as SchedulingStates;
        for (const key of ["current", "again", "hard", "good", "easy"] as const) {
          if (!output[key] || typeof output[key] !== "object" || Array.isArray(output[key]))
            throw Error(`Scheduling script removed the ${key} state.`);
        }
        return output;
      } finally {
        settled.value.dispose();
      }
    } finally {
      result.value.dispose();
    }
  } catch (error) {
    throw Error(`Custom scheduling: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    vm.dispose();
    runtime.dispose();
  }
}

/** Syntax validation only; saving a script never runs its scheduling rules. */
export function validateCustomScheduling(source: string) {
  const vm = engine.newContext();
  vm.runtime.setMemoryLimit(16 * 1024 * 1024);
  const deadline = performance.now() + 250;
  vm.runtime.setInterruptHandler(() => performance.now() >= deadline);
  try {
    const result = vm.evalCode(
      `(async (states, customData, ctx) => {\n${source}\n})`,
      "custom-scheduling.js",
    );
    if (result.error) {
      const error = vm.dump(result.error);
      result.error.dispose();
      throw Error(error?.message ?? "Invalid scheduling script.");
    }
    result.value.dispose();
  } finally {
    vm.dispose();
  }
}
