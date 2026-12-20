import { Button } from "@orbit/ui/button";
import { Field, FieldContent, FieldTitle, FieldDescription } from "@orbit/ui/components/ui/field";
import type { useRetentionWorkload } from "./use-retention-workload";

interface RetentionWorkloadProps {
  /** Current state of the retention workload. */
  state: ReturnType<typeof useRetentionWorkload>["state"];
  /** Identifies equivalent reads in the query cache. */
  cacheKey: string;
  /** Value preceding the change. */
  before: number;
  /** Value following the change. */
  after: number;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Estimates workload for the chosen retention target. */
  estimate: () => void;
}

export function RetentionWorkload({
  state,
  cacheKey,
  before,
  after,
  disabled,
  estimate,
}: RetentionWorkloadProps) {
  const baseline = Math.round(before);
  const target = Math.round(after);
  const current = state.key === cacheKey;
  const costs = current ? state.costs : undefined;
  const factor =
    costs && costs[String(baseline)] > 0
      ? costs[String(target)] / costs[String(baseline)]
      : undefined;
  return (
    <Field orientation="horizontal" className="items-start gap-3">
      <FieldContent>
        <FieldTitle>Retention workload</FieldTitle>
        <FieldDescription role="status">
          {current && state.job
            ? "Estimating from this preset’s cards…"
            : current && state.error
              ? state.error
              : !disabled && factor !== undefined && Number.isFinite(factor)
                ? `Estimated ${factor.toFixed(2)}× workload at ${target}% versus ${baseline}% retention, using the current parameters for both. This is a model estimate, not a daily review count.`
                : "Compare retention targets using this preset’s cards and current parameters. Targets are rounded to the nearest percent."}
        </FieldDescription>
      </FieldContent>
      <Button size="sm" variant="secondary" disabled={disabled || !!state.job} action={estimate}>
        Estimate workload
      </Button>
    </Field>
  );
}
