import {
  Table,
  TableHeader,
  TableBody,
  TableHead,
  TableRow,
  TableCell,
} from "@orbit/ui/components/ui/table";
import { Button } from "@orbit/ui/button";
import { Field, FieldContent, FieldDescription, FieldTitle } from "@orbit/ui/components/ui/field";
import type { EvaluationResult } from "@orbit/contracts";
import type { EvaluationState } from "./use-preset-optimization";

function Scores({ label, result }: { label: string; result: EvaluationResult }) {
  return (
    <TableRow>
      <TableHead scope="row" className="text-left font-normal">
        {label}
      </TableHead>
      <TableCell>{result.logLoss.toFixed(4)}</TableCell>
      <TableCell>{(result.rmseBins * 100).toFixed(2)}%</TableCell>
    </TableRow>
  );
}

export function EvaluationField({
  state,
  disabled,
  evaluate,
}: {
  state: EvaluationState;
  disabled: boolean;
  evaluate: () => void;
}) {
  return (
    <div className="grid gap-2 border-t pt-3">
      <Field orientation="horizontal" className="items-start gap-3">
        <FieldContent>
          <FieldTitle>Prediction accuracy</FieldTitle>
          <FieldDescription>
            Lower log loss and binned error indicate a closer fit to your review history.
          </FieldDescription>
        </FieldContent>
        <Button variant="secondary" size="sm" disabled={disabled} onClick={evaluate}>
          Evaluate
        </Button>
      </Field>
      <div aria-live="polite">
        {(state.saved || state.staged) && (
          <Table
            className="w-full text-right text-control tabular-nums"
            aria-label="FSRS evaluation"
          >
            <TableHeader className="text-muted-foreground">
              <TableRow>
                <TableHead scope="col" className="text-left font-medium">
                  Parameters
                </TableHead>
                <TableHead scope="col" className="text-right font-medium">
                  Log loss
                </TableHead>
                <TableHead scope="col" className="text-right font-medium">
                  RMSE (bins)
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {state.saved && <Scores label="Saved" result={state.saved} />}
              {state.staged && <Scores label="Draft" result={state.staged} />}
            </TableBody>
          </Table>
        )}
        {state.message && <p className="text-control text-muted-foreground">{state.message}</p>}
      </div>
    </div>
  );
}
