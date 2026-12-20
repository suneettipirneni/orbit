import { Button } from "@orbit/ui/button";
import { Field, FieldContent, FieldDescription, FieldTitle } from "@orbit/ui/components/ui/field";
import type { usePresetOptimization } from "./use-preset-optimization";

interface OptimizationFieldProps {
  /** Current state of the optimization field. */
  state: ReturnType<typeof usePresetOptimization>["state"];
  /** Days since the last FSRS parameter fit. */
  daysSinceOptimization: number;
  /** Items that cannot be included in the operation. */
  unavailable: string;
  /** Fits scheduling parameters to review history. */
  optimize: () => void;
}

export function OptimizationField({
  state,
  daysSinceOptimization,
  unavailable,
  optimize,
}: OptimizationFieldProps) {
  let description = unavailable || "Fit scheduling parameters to this preset’s review history.";
  if (state.phase === "running") description = "Fitting parameters on this device…";
  if (state.phase === "stopped") description = "Optimization stopped.";
  if (state.phase === "error") description = state.message;
  if (state.phase === "ready") {
    const { items, optimizationId, healthCheckPassed } = state.result;
    description = items
      ? `${items.toLocaleString()} training ${items === 1 ? "example" : "examples"}. ` +
        (optimizationId
          ? "Save changes to apply the new parameters."
          : "The current parameters already fit.")
      : "No eligible review history for this preset.";
    if (healthCheckPassed !== undefined)
      description += healthCheckPassed
        ? " Fit check passed."
        : " Fit check indicates low accuracy.";
  }
  return (
    <Field orientation="horizontal" className="items-start gap-3 border-t pt-3">
      <FieldContent>
        <FieldTitle>FSRS parameters</FieldTitle>
        <FieldDescription role={state.phase === "error" ? "alert" : "status"}>
          {description}
        </FieldDescription>
        {daysSinceOptimization > 30 && state.phase !== "ready" && (
          <FieldDescription>
            It has been over 30 days since the last recorded optimization. Optimize again to account
            for recent review history.
          </FieldDescription>
        )}
      </FieldContent>
      <Button
        size="sm"
        variant="secondary"
        disabled={
          !!unavailable ||
          state.phase === "running" ||
          (state.phase === "ready" && !!state.result.optimizationId)
        }
        action={optimize}
      >
        Optimize
      </Button>
    </Field>
  );
}
