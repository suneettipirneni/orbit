import type { RunAction } from "@orbit/react-hooks";
import { useReducer, useState } from "react";
import { ChartNoAxesCombined } from "lucide-react";
import type { DeckPresets } from "@orbit/contracts";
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
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
  EmptyMedia,
} from "@orbit/ui/components/ui/empty";
import { Spinner } from "@orbit/ui/components/ui/spinner";
import { Assumptions, readAssumptions, type Draft } from "./assumptions";
import { Forecast } from "./forecast";
import { useSimulation } from "./use-simulation";
import { RetentionEstimate } from "./retention-estimate";
interface SimulationDialogProps {
  /** Original simulation dialog input before local changes. */
  source: DeckPresets;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Starts work through the shared action controller. */
  runAction: RunAction;
}

export function SimulationDialog({ source, disabled, runAction }: SimulationDialogProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Field orientation="horizontal">
        <FieldContent>
          <FieldTitle>Study simulator</FieldTitle>
          <FieldDescription>
            {disabled
              ? "Save your changes before simulating."
              : "Estimate daily workload and retained cards with your saved preset."}
          </FieldDescription>
        </FieldContent>
        <Button variant="secondary" size="sm" disabled={disabled} onClick={() => setOpen(true)}>
          Simulate
        </Button>
      </Field>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!disabled) setOpen(value);
        }}
      >
        <DialogContent
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-4xl"
          showCloseButton={!disabled}
        >
          <DialogHeader>
            <DialogTitle>Study simulator</DialogTitle>
            <DialogDescription>{source.deckName} · Saved preset · Forecast only</DialogDescription>
          </DialogHeader>
          {open && (
            <SimulationForm source={source} close={() => setOpen(false)} runAction={runAction} />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
interface SimulationFormProps {
  /** Original simulation form input before local changes. */
  source: DeckPresets;
  /** Dismisses the current surface. */
  close: () => void;
  /** Starts work through the shared action controller. */
  runAction: RunAction;
}

export function SimulationForm({ source, close, runAction }: SimulationFormProps) {
  const preset = source.presets.find((p) => p.id === source.assigned)!;
  const [draft, patch] = useReducer(
    (state: Draft, patch: Partial<Draft>) => ({ ...state, ...patch }),
    {
      days: "365",
      additionalCards: "0",
      newPerDay: "20",
      reviewsPerDay: "200",
      retentionPercent: String(source.deckRetentionPercent ?? preset.retentionPercent),
      includeExisting: true,
    },
  );
  const simulation = useSimulation(runAction);
  const busy = !!simulation.job;
  const assumptions = readAssumptions(draft);
  const stale =
    simulation.forecast &&
    Object.entries(assumptions).some(
      ([key, value]) => value !== simulation.forecast!.input[key as keyof typeof assumptions],
    );
  function run(estimating = false) {
    if (!busy)
      void simulation.run(
        { ...readAssumptions(draft), ticket: source.ticket, presetId: source.assigned },
        estimating,
      );
  }
  return (
    <form
      className="flex min-h-0 flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        run();
      }}
    >
      <div className="grid gap-6 sm:grid-cols-[220px_minmax(0,1fr)]">
        <Assumptions draft={draft} change={patch} busy={busy} />
        <div className="flex min-w-0 flex-col gap-3" aria-live="polite" aria-busy={busy}>
          {simulation.estimate && (
            <RetentionEstimate
              estimate={simulation.estimate}
              assumptions={assumptions}
              busy={busy}
              onUse={(retentionPercent) => patch({ retentionPercent: String(retentionPercent) })}
            />
          )}
          {simulation.forecast ? (
            <>
              <Forecast result={simulation.forecast.result} />
              {stale && (
                <p role="status" className="text-control text-muted-foreground">
                  Assumptions changed. Run again to update this forecast.
                </p>
              )}
            </>
          ) : (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  {busy ? <Spinner /> : <ChartNoAxesCombined />}
                </EmptyMedia>
                <EmptyTitle>
                  {busy
                    ? simulation.estimating
                      ? "Estimating retention"
                      : "Calculating forecast"
                    : "Explore your study workload"}
                </EmptyTitle>
                <EmptyDescription>
                  {busy
                    ? "Your collection remains unchanged."
                    : "Set daily limits and retention, then run a forecast. Daily limits here are independent of your deck settings."}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
          {simulation.error && <FieldError role="alert">{simulation.error}</FieldError>}
        </div>
      </div>
      <DialogFooter>
        {busy ? (
          <Button
            variant="secondary"
            type="button"
            disabled={simulation.stopping}
            action={() => simulation.stop()}
          >
            {simulation.stopping
              ? "Stopping…"
              : simulation.estimating
                ? "Stop estimation"
                : "Stop simulation"}
          </Button>
        ) : (
          <Button variant="secondary" type="button" onClick={close}>
            Close
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={(event) => {
            if (event.currentTarget.form?.reportValidity()) run(true);
          }}
        >
          Estimate retention
        </Button>
        <Button type="submit" disabled={busy}>
          {busy && <Spinner data-icon="inline-start" />}Run simulation
        </Button>
      </DialogFooter>
    </form>
  );
}
