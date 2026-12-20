import type { RunAction } from "@orbit/react-hooks";
import { useState } from "react";
import { Button } from "@orbit/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@orbit/ui/components/ui/dialog";
import {
  Field,
  FieldContent,
  FieldTitle,
  FieldDescription,
  FieldError,
} from "@orbit/ui/components/ui/field";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@orbit/ui/components/ui/table";
import { Spinner } from "@orbit/ui/components/ui/spinner";
import { useBatchOptimization } from "./use-batch-optimization";
const labels = {
  optimized: "Ready to apply",
  unchanged: "Already fitted",
  "no-history": "No review history",
  failed: "Could not fit",
};
interface BatchOptimizationDialogProps {
  /** Identifier of the deck in the collection. */
  deckId: number;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Starts work through the shared action controller. */
  runAction: RunAction;
  /** Notifies the owner after a successful save. */
  saved: () => void;
}

export function BatchOptimizationDialog({
  deckId,
  disabled,
  runAction,
  saved,
}: BatchOptimizationDialogProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Field orientation="horizontal">
        <FieldContent>
          <FieldTitle>All presets</FieldTitle>
          <FieldDescription>
            Fit each preset using its saved training history. Review results before applying.
          </FieldDescription>
        </FieldContent>
        <Button size="sm" variant="secondary" disabled={disabled} onClick={() => setOpen(true)}>
          Optimize all
        </Button>
      </Field>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!disabled) setOpen(value);
        }}
      >
        <DialogContent
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl"
          showCloseButton={!disabled}
        >
          <DialogHeader>
            <DialogTitle>Optimize all presets</DialogTitle>
            <DialogDescription>
              Collection-wide · Existing due dates stay unchanged
            </DialogDescription>
          </DialogHeader>
          {open && (
            <BatchForm
              deckId={deckId}
              close={() => setOpen(false)}
              runAction={runAction}
              saved={() => {
                setOpen(false);
                saved();
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
interface BatchFormProps {
  /** Identifier of the deck in the collection. */
  deckId: number;
  /** Starts work through the shared action controller. */
  runAction: RunAction;
  /** Dismisses the current surface. */
  close: () => void;
  /** Notifies the owner after a successful save. */
  saved: () => void;
}

export function BatchForm({ deckId, runAction, close, saved }: BatchFormProps) {
  const { state, run, stop, apply } = useBatchOptimization(deckId, runAction, saved);
  const running = state.phase === "running",
    applying = state.phase === "applying";
  const changed = state.result?.rows.filter((row) => row.status === "optimized").length ?? 0;
  return (
    <>
      {state.result ? (
        <div className="max-h-[50vh] overflow-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Preset</TableHead>
                <TableHead className="text-right">Decks</TableHead>
                <TableHead className="text-right">Examples</TableHead>
                <TableHead>Result</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {state.result.rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="max-w-64 whitespace-normal break-words">
                    {row.name}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{row.decks}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {row.items.toLocaleString()}
                  </TableCell>
                  <TableCell className="max-w-64 whitespace-normal">
                    {labels[row.status]}
                    {row.error && <p className="mt-1 text-xs text-muted-foreground">{row.error}</p>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          {running && <Spinner />}
          {running
            ? "Fitting saved presets on this device…"
            : "Each preset keeps its search and review cutoff. No parameters are saved until you apply the results."}
        </p>
      )}
      {state.result && (
        <p role="status" className="text-sm text-muted-foreground">
          {changed
            ? `${changed} ${changed === 1 ? "preset has" : "presets have"} new parameters. Applying can be undone.`
            : "No parameter changes. Save results to record this optimization date."}
        </p>
      )}
      {state.error && <FieldError role="alert">{state.error}</FieldError>}
      <DialogFooter>
        <Button variant="secondary" disabled={applying} action={() => (running ? stop() : close())}>
          {running ? "Stop optimization" : "Close"}
        </Button>
        {!running && (
          <Button disabled={applying} action={() => (state.result ? apply() : run())}>
            {applying
              ? "Applying…"
              : state.result
                ? changed
                  ? "Apply parameters"
                  : "Save results"
                : "Run optimization"}
          </Button>
        )}
      </DialogFooter>
    </>
  );
}
