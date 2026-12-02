import type { SimulationOptions } from "@orbit/contracts";
import { Alert, AlertTitle, AlertDescription } from "@orbit/ui/components/ui/alert";
import { Button } from "@orbit/ui/button";
export function RetentionEstimate({
  estimate,
  assumptions,
  busy,
  onUse,
}: {
  estimate: { input: SimulationOptions; retentionPercent: number };
  assumptions: SimulationOptions;
  busy: boolean;
  onUse: (value: number) => void;
}) {
  const stale = Object.entries(assumptions).some(
    ([key, value]) =>
      key !== "retentionPercent" && value !== estimate.input[key as keyof SimulationOptions],
  );
  return (
    <Alert>
      <AlertTitle>Estimated retention · {estimate.retentionPercent}%</AlertTitle>
      <AlertDescription>
        <p>
          {stale
            ? "Assumptions changed. Estimate again before using this target."
            : "Anki’s estimate balances retained knowledge against study time for this scenario. It is not a guarantee."}
        </p>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={busy || stale}
          onClick={() => onUse(estimate.retentionPercent)}
        >
          Use in forecast
        </Button>
        <p>Using this estimate only updates the forecast. Your deck settings stay unchanged.</p>
      </AlertDescription>
    </Alert>
  );
}
